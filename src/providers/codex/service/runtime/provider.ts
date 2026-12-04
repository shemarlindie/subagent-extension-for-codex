import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";

import { z } from "zod";

import { CommandCache } from "../../../../core/service/features/providers/command-cache.ts";
import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import type { ProviderTaskPolicy } from "../../../../core/service/features/providers/task-policy.ts";
import type {
  Provider,
  RunContext,
  TurnOutput,
} from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { Capabilities } from "../../../../core/shared/providers/types.ts";
import type { Task } from "../../../../core/shared/tasks/model.ts";
import {
  storedOptions,
  type PermissionProfile,
} from "../../shared/settings.ts";
import { readWorkspaceSkills } from "../configuration/workspace-skills.ts";
import { baseline } from "../reporting/usage.ts";
import { ConnectionLost, type AppServerClient } from "./app-server-client.ts";
import { ChildAgents } from "./child-agents.ts";
import { commandList } from "./commands.ts";
import type { Submission } from "./dispatch-turn.ts";
import type { PatchFile } from "./file-approvals.ts";
import { terminalOutput } from "./finish-turn.ts";
import { runNativeTurn, type CodexTurnSettings } from "./native-turn.ts";
import { cleanTerminals } from "./retained-execution.ts";
import { setRootArchived } from "./session-root.ts";
import { deleteSessionTree, sessionTree } from "./session-tree.ts";
import { settleChildren } from "./settle-children.ts";
import {
  CodexStartupError,
  executionState,
  TaskServer,
  waitForExit,
  withTaskServer,
  type ExecutionState,
  type LaunchSettings,
} from "./task-server.ts";

export interface CodexRuntimeOptions {
  socketRoot: string;
  dataDirectory: string;
  sessionLaunch(): Promise<LaunchSettings>;
  settings(task: Task, retryFailed: boolean): Promise<CodexTurnSettings>;
  taskPolicy: ProviderTaskPolicy;
  capabilities: Capabilities;
  fullEvents?: boolean;
  request?(
    this: void,
    ctx: RunContext,
    method: string,
    params: Record<string, unknown>,
    id: string | number,
    signal: AbortSignal,
    mode: PermissionProfile,
    files?: PatchFile[],
  ): Promise<unknown>;
}

function commandReadFailed(error: unknown): never {
  logError("provider.commands_failed", error);
  throw error;
}

export class CodexProvider implements Provider {
  private commandCache = new CommandCache();
  readonly id = "codex";
  readonly taskPolicy;
  readonly capabilities;
  constructor(private options: CodexRuntimeOptions) {
    this.taskPolicy = options.taskPolicy;
    this.capabilities = options.capabilities;
  }

  readonly sessionDeletionScope = "tree";

  private async withSession<T>(
    task: Task,
    use: (client: AppServerClient) => Promise<T>,
  ) {
    const settings = await this.options.sessionLaunch();

    const cwd = task.workspace ?? task.repository;

    // Archiving can remove a clean worktree before a user manages its native session.
    const available = existsSync(cwd);

    if (
      !available &&
      settings.env.CODEX_HOME &&
      !isAbsolute(settings.env.CODEX_HOME)
    ) {
      throw new Error(
        `The task folder ${cwd} is gone. Restore it or restart the service with the original Codex home as an absolute CODEX_HOME.`,
      );
    }

    return withTaskServer(
      this.options.socketRoot,
      available ? cwd : this.options.socketRoot,
      settings,
      use,
    );
  }

  async sessionDeletionStatus(task: Task) {
    try {
      const result = await this.withSession(task, (client) =>
        sessionTree(client, task),
      );

      return { available: true, ...result };
    } catch (error) {
      if (error instanceof z.ZodError) {
        logError("provider.session_tree_unverified", error, {
          task_id: task.id,
        });
      }

      return {
        available: false,
        message:
          error instanceof Error && !(error instanceof z.ZodError)
            ? error.message
            : "Codex could not verify the session tree.",
      };
    }
  }

  async deleteSession(task: Task, expectedVersion?: string) {
    await this.withSession(task, (client) =>
      deleteSessionTree(client, task, expectedVersion),
    );
  }

  async setSessionArchived(task: Task, archived: boolean) {
    await this.withSession(task, (client) =>
      setRootArchived(client, task, archived),
    );
  }

  async commands(task: Task, purpose: "suggest" | "send" = "suggest") {
    // Slash commands always start a new turn.
    task = { ...task, turn: task.turn + 1 };
    const cwd = task.workspace ?? task.repository;

    const settings = await this.options
      .settings(task, purpose === "send")
      .catch(commandReadFailed);

    const { project_config, integrations } = storedOptions.parse(
      task.provider_options?.codex,
    );

    const discover = () =>
      withTaskServer(this.options.socketRoot, cwd, settings, async (client) => {
        if (purpose === "suggest") {
          client.verifyDiscoveryHome(settings.discoveryHome);
        }

        return commandList((await readWorkspaceSkills(client, task)).available);
      });

    if (purpose === "send") return discover().catch(commandReadFailed);

    const key = JSON.stringify([
      task.repository,
      cwd,
      settings.executable,
      settings.discoveryHome,
      project_config,
      integrations,
    ]);

    return this.commandCache.get(key, discover);
  }

  async run(ctx: RunContext, prompt: string) {
    if (!ctx.execution || !ctx.task.workspace) {
      throw new Error("Missing task execution context.");
    }

    const settings = await this.options
      .settings(ctx.task, true)
      .catch((error) => {
        ctx.promptHeld();
        throw error;
      });

    const key = randomUUID();
    const server = new TaskServer(this.options.socketRoot, key);

    const { model, permissions } = settings;

    const state: ExecutionState = {
      owner: { key },
      policy: {
        model,
        permissions,
        executable: settings.executable,
      },
      observed: [],
      baseline: baseline(ctx.task),
      promptId: ctx.execution.submissionId ?? randomUUID(),
      dispatched: false,
    };

    ctx.execution.save(state);

    const pid = await server
      .start(settings, ctx.task.workspace)
      .catch((error) => {
        ctx.promptHeld();
        throw error;
      });

    state.owner.pid = pid;

    try {
      ctx.execution.save(state);
    } catch (error) {
      await server.retire(pid);
      throw error;
    }

    return this.execute(server, ctx, state, {
      text: prompt,
      command: ctx.command,
    });
  }

  async recover(ctx: RunContext, saved: Record<string, unknown>) {
    const state = executionState.parse(saved);
    const server = new TaskServer(this.options.socketRoot, state.owner.key);

    if (state.outcome && (!state.retained || state.retained.retiring)) {
      // Codex removes the advertised alias on graceful exit. A dangling alias
      // after a hard exit still requires the crash hold.
      if (!state.retained) ctx.execution?.terminal(state.outcome.completedAt);

      if (await entryExists(server.endpoint)) {
        await this.retire(server, ctx, state);
      } else if (
        state.owner.pid &&
        (await entryExists(dirname(server.endpoint)))
      ) {
        // A removed directory is the service's durable receipt that retirement finished.
        await waitForExit(state.owner.pid).catch((cause) => {
          throw lostExecution(state, cause);
        });
      }

      return terminalOutput(state.outcome, state.manualCompact);
    }

    if (!state.dispatched) {
      ctx.promptHeld();

      if (state.retained || (await entryExists(dirname(server.endpoint)))) {
        await this.retire(server, ctx, state);
      }

      throw new RunError(
        "prompt_held",
        "The service stopped before submitting the prompt.",
      );
    }

    return this.execute(server, ctx, state, { text: "" });
  }

  private async execute(
    server: TaskServer,
    ctx: RunContext,
    state: ExecutionState,
    submission: Submission,
  ): Promise<TurnOutput> {
    let client: AppServerClient | undefined;
    let held = false;
    let ownershipLost = false;

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        client = await server
          .connect(state.owner.pid)
          .catch((cause: unknown) => {
            if (cause instanceof CodexStartupError) throw cause;
            throw lostExecution(state, cause);
          });

        try {
          for (;;) {
            const result = await runNativeTurn(
              client,
              ctx,
              state,
              submission,
              this.options,
              () => {
                attempt = 0;
              },
            );

            if (!("submission" in result)) return result;
            state = result.state;
            submission = result.submission;
          }
        } catch (error) {
          if (!(error instanceof ConnectionLost)) throw error;
          await client.close();
          client = undefined;
        }
      }

      throw new RunError(
        "execution_lost",
        "Codex repeatedly lost its connection.",
      );
    } catch (error) {
      const rejected =
        error instanceof RunError && error.code === "start_rejected";

      if (!state.dispatched && !rejected) {
        ctx.promptHeld();
      }

      ownershipLost = error instanceof ExecutionLost;

      held =
        state.dispatched &&
        error instanceof RunError &&
        error.code === "turn_reconciliation_held";

      // Unattended children still need their deadline and workspace owner. Stop this
      // verified server if its retained turn can no longer be reconciled.
      if (held && state.retained) {
        held = false;
        throw lostExecution(state, error);
      }

      if (state.retained && submission.command && rejected) {
        throw new RunError("command_rejected", error.message);
      }

      throw error;
    } finally {
      if (held) await client?.close();
      else await this.retire(server, ctx, state, client, ownershipLost);
    }
  }

  private async retire(
    server: TaskServer,
    ctx: RunContext,
    state: ExecutionState,
    client?: AppServerClient,
    ownershipLost = false,
  ) {
    try {
      // An interrupted root can leave children running until the server retires.
      if (
        !ownershipLost &&
        (state.dispatched || state.retained) &&
        state.threadId &&
        (state.outcome?.status !== "completed" || state.retained)
      ) {
        client ??= await server.connect(state.owner.pid);

        try {
          await settleChildren(client, state.threadId);
          if (state.policy.effective?.subagents) await cleanTerminals(client);

          if (state.retained && !state.retained.retiring) {
            const children = new ChildAgents(client, state, ctx);

            await children.replayRetained(
              children.activity(!!this.options.fullEvents),
              true,
            );
          }
        } catch (error) {
          await server.retire(state.owner.pid, client);
          throw error;
        }
      }

      if (state.threadId && client) {
        await client
          .request("thread/unsubscribe", { threadId: state.threadId })
          .catch(() => undefined);
      }

      await server.retire(state.owner.pid, client);
    } catch (cause) {
      throw lostExecution(state, cause);
    }
  }
}

async function entryExists(path: string) {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function lostExecution(state: ExecutionState, cause: unknown) {
  return new ExecutionLost(
    String(cause),
    state.outcome?.status === "completed" ? state.outcome.reply : undefined,
  );
}
