import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";

import { z } from "zod";

import { CommandCache } from "../../../../core/service/features/providers/command-cache.ts";
import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import type {
  Provider,
  RunContext,
  TurnOutput,
} from "../../../../core/service/features/providers/types.ts";
import { entryAt } from "../../../../core/service/platform/filesystem/entry-at.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { Task } from "../../../../core/shared/tasks/model.ts";
import { storedOptions } from "../../shared/settings.ts";
import { codexTaskPolicy } from "../configuration/task-policy.ts";
import { readWorkspaceSkills } from "../configuration/workspace-skills.ts";
import { baseline } from "../reporting/usage.ts";
import { ConnectionLost, type AppServerClient } from "./app-server-client.ts";
import { childAgents } from "./child-agents.ts";
import { commandList } from "./commands.ts";
import type { Submission } from "./dispatch-turn.ts";
import { terminalOutput } from "./finish-turn.ts";
import { runNativeTurn, type CodexTurnSettings } from "./native-turn.ts";
import { cleanTerminals } from "./retained-execution.ts";
import { retireHeldExecution } from "./retire-held-execution.ts";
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
import { requireCheckpoint, type CodexContext } from "./turn-context.ts";

export interface CodexRuntimeOptions {
  socketRoot: string;
  sessionLaunch(): Promise<LaunchSettings>;
  settings(task: Task, retryFailed: boolean): Promise<CodexTurnSettings>;
  fullEvents?: boolean;
}

function commandReadFailed(error: unknown): never {
  logError("provider.commands_failed", error);
  throw error;
}

export class CodexProvider implements Provider {
  private commandCache = new CommandCache();
  readonly id = "codex";
  readonly taskPolicy = codexTaskPolicy;
  readonly capabilities = {
    interrupt: true,
    session_continue: true,
    session_state_portable: false,
    interactive_input: true,
    worktree: true,
    cost_budget: false,
    runtime_budget: true,
    token_budget: false,
    subagents: true,
    parallel_subagents: true,
    dynamic_subagents: false,
    slash_commands: true,
  };

  constructor(private options: CodexRuntimeOptions) {}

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
    requireCheckpoint(ctx);

    if (!ctx.task.workspace) {
      throw new Error("Missing task execution context.");
    }

    const holdPrompt = (error: unknown): never => {
      ctx.promptHeld();
      throw error;
    };

    const settings = await this.options
      .settings(ctx.task, true)
      .catch(holdPrompt);

    const key = randomUUID();
    const server = new TaskServer(this.options.socketRoot, key);

    const state: ExecutionState = {
      owner: { key },
      policy: { model: settings.model },
      observed: [],
      baseline: baseline(ctx.task),
      promptId: ctx.execution.submissionId ?? randomUUID(),
      dispatched: false,
    };

    ctx.execution.save(state);

    const pid = await server
      .start(settings, ctx.task.workspace)
      .catch(holdPrompt);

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

  abandon(...args: Parameters<NonNullable<Provider["abandon"]>>) {
    return retireHeldExecution(this.options.socketRoot, ...args);
  }

  async recover(ctx: RunContext, saved: Record<string, unknown>) {
    requireCheckpoint(ctx);
    const parsed = executionState.safeParse(saved);

    if (!parsed.success) {
      throw new RunError(
        "turn_reconciliation_held",
        "Codex could not verify the saved execution.",
      );
    }

    const state = parsed.data;

    if (state.retirement) {
      if (state.retirement === "requested") {
        try {
          await this.abandon(state, true, (signal) => signal());
          state.retirement = "confirmed";
          ctx.execution.save(state);
        } catch (cause) {
          throw lostExecution(state, cause);
        }
      }

      if (state.outcome) {
        if (!state.retained) ctx.execution.terminal(state.outcome.completedAt);

        return terminalOutput(state.outcome, state.manualCompact);
      }

      throw lostExecution(
        state,
        "The original server stopped before the turn could be verified.",
      );
    }

    if (state.dispatched && !state.owner.pid) {
      throw new RunError(
        "turn_reconciliation_held",
        "Codex could not verify the saved execution owner.",
      );
    }

    const server = new TaskServer(this.options.socketRoot, state.owner.key);

    if (state.outcome && (!state.retained || state.retained.retiring)) {
      // Codex removes the advertised alias on graceful exit. A dangling alias
      // after a hard exit still requires the crash hold.
      if (!state.retained) ctx.execution.terminal(state.outcome.completedAt);

      if (await entryAt(server.endpoint)) {
        await this.retire(server, ctx, state);
      } else if (state.owner.pid && (await entryAt(dirname(server.endpoint)))) {
        // A removed directory is the service's durable receipt that retirement finished.
        await waitForExit(state.owner.pid).catch((cause) => {
          throw lostExecution(state, cause);
        });
      }

      return terminalOutput(state.outcome, state.manualCompact);
    }

    if (!state.dispatched) {
      ctx.promptHeld();

      if (state.retained || (await entryAt(dirname(server.endpoint)))) {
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
    ctx: CodexContext,
    state: ExecutionState,
    submission: Submission,
  ): Promise<TurnOutput> {
    let client: AppServerClient | undefined;
    let held = false;
    let ownershipLost = false;

    try {
      let disconnects = 0;

      while (disconnects < 3) {
        client ??= await server
          .connect(state.owner.pid)
          .catch((cause: unknown) => {
            if (cause instanceof CodexStartupError) throw cause;
            throw lostExecution(state, cause);
          });

        try {
          const result = await runNativeTurn(
            { client, ctx, state },
            submission,
            !!this.options.fullEvents,
            () => {
              disconnects = 0;
            },
          );

          if (!("submission" in result)) return result;
          state = result.state;
          submission = result.submission;
        } catch (error) {
          if (!(error instanceof ConnectionLost)) throw error;
          await client.close();
          client = undefined;
          disconnects++;
        }
      }

      throw new RunError(
        "execution_lost",
        "Codex repeatedly lost its connection.",
      );
    } catch (error) {
      const code = error instanceof RunError ? error.code : undefined;
      if (!state.dispatched && code !== "start_rejected") ctx.promptHeld();
      ownershipLost = error instanceof ExecutionLost;

      if (state.dispatched && code === "turn_reconciliation_held") {
        // Retained children still need a deadline. Retire their verified server.
        if (state.retained) throw lostExecution(state, error);
        held = true;
      }

      if (
        state.retained &&
        submission.command &&
        error instanceof RunError &&
        code === "start_rejected"
      ) {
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
    ctx: CodexContext,
    state: ExecutionState,
    client?: AppServerClient,
    ownershipLost = false,
  ) {
    // An interrupted root can leave children running until the server retires.
    const root =
      !ownershipLost &&
      (state.retained ||
        (state.dispatched && state.outcome?.status !== "completed")) &&
      state.threadId;

    try {
      if (root) client ??= await server.connect(state.owner.pid);

      try {
        if (root && client) {
          await settleChildren(client, root);
          if (state.policy.effective?.subagents) await cleanTerminals(client);

          if (state.retained && !state.retained.retiring) {
            const children = childAgents(
              { client, ctx, state },
              !!this.options.fullEvents,
            );

            await children.replayRetained(true);
          }
        }
      } finally {
        await this.shutDown(server, ctx, state, client);
      }
    } catch (cause) {
      throw lostExecution(state, cause);
    }
  }

  /** A held retry records its shutdown request so a restart can confirm it. */
  private async shutDown(
    server: TaskServer,
    ctx: CodexContext,
    state: ExecutionState,
    client?: AppServerClient,
  ) {
    if (!ctx.task.execution?.retrying_held_turn) {
      await server.retire(state.owner.pid, client);

      return;
    }

    await server.retire(state.owner.pid, client, async (signal) => {
      state.retirement = "requested";
      ctx.execution.save(state);

      try {
        await signal();
      } catch (error) {
        // A recorded request means the signal was sent, so a later check only waits.
        delete state.retirement;
        ctx.execution.save(state);
        throw error;
      }
    });

    state.retirement = "confirmed";
    ctx.execution.save(state);
  }
}

function lostExecution(state: ExecutionState, cause: unknown) {
  return new ExecutionLost(
    String(cause),
    state.outcome?.status === "completed"
      ? terminalOutput(state.outcome, state.manualCompact)
      : undefined,
  );
}
