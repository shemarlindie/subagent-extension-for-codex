import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";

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
import { promptReceived } from "./native-history.ts";
import { runNativeTurn, type CodexTurnSettings } from "./native-turn.ts";
import { cleanTerminals } from "./retained-execution.ts";
import { setRootArchived } from "./session-root.ts";
import { deleteSessionTree, sessionTree } from "./session-tree.ts";
import { settleTurns } from "./settle-turns.ts";
import {
  CodexStartupError,
  executionState,
  serverRunning,
  TaskServer,
  withTaskServer,
  type ExecutionState,
  type LaunchSettings,
} from "./task-server.ts";
import {
  requireCheckpoint,
  updateTurn,
  type CodexContext,
  type ConnectedTurn,
} from "./turn-context.ts";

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

  /** A turn never outlives the service. Stop its server, then end the turn. */
  async recover(ctx: RunContext, saved: Record<string, unknown>) {
    requireCheckpoint(ctx);
    const state = executionState.parse(saved);
    const server = new TaskServer(this.options.socketRoot, state.owner.key);

    if (state.outcome && !state.retained) {
      ctx.execution.terminal(state.outcome.completedAt);
    }

    // Service startup waits for this, not for a stop that can take seconds.
    ctx.execution.active();

    if (!state.dispatched) ctx.promptHeld();
    await this.stop(server, ctx, state);

    return lostTurn(state);
  }

  private async execute(
    server: TaskServer,
    ctx: CodexContext,
    state: ExecutionState,
    submission: Submission,
  ): Promise<TurnOutput> {
    let client: AppServerClient | undefined;
    let ownershipLost = false;
    let stopped = false;

    try {
      client = await server.connect(state.owner.pid).catch((cause: unknown) => {
        if (cause instanceof CodexStartupError) throw cause;
        throw lostExecution(state, cause);
      });

      for (;;) {
        const result = await runNativeTurn(
          { client, ctx, state },
          submission,
          !!this.options.fullEvents,
        );

        if (!("submission" in result)) return result;
        state = result.state;
        submission = result.submission;
      }
    } catch (error) {
      const code = error instanceof RunError ? error.code : undefined;
      if (!state.dispatched && code !== "start_rejected") ctx.promptHeld();
      ownershipLost = error instanceof ExecutionLost;

      if (error instanceof ConnectionLost) {
        // Reconnect only to stop the server, then end the turn as lost.
        stopped = true;
        await client?.close();
        await this.stop(server, ctx, state);

        return lostTurn(state);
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
      if (!stopped) {
        await this.stop(server, ctx, state, client, ownershipLost);
      }
    }
  }

  /**
   * Stops the server with at most one SIGTERM. Ending its turns first lets that
   * signal exit at once and end their commands. A clean exit is what proves
   * the workspace safe, so a failure to end the turns is only logged.
   */
  private async stop(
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
      if (
        root &&
        !state.signalled &&
        (client || (await entryAt(server.endpoint)))
      ) {
        try {
          client ??= await server.connect(state.owner.pid);
          await this.endTurns({ client, ctx, state }, root);
        } catch (error) {
          logError("provider.turn_stop_failed", error, {
            thread_id: root,
          });
        }
      }

      await server.retire(state.owner.pid, {
        client,
        signalled: state.signalled,
        signalling: () => updateTurn({ ctx, state }, { signalled: true }),
      });
    } catch (cause) {
      throw stopFailure(state, cause);
    }
  }

  /** Interrupts the server's turns and records what a lost turn left behind. */
  private async endTurns(run: ConnectedTurn, root: string) {
    const { client, ctx, state } = run;
    // A root with an outcome has finished.
    await settleTurns(client, state.outcome ? root : undefined);

    // A lost start reply leaves the prompt's delivery unknown. Ask Codex.
    if (
      state.dispatched &&
      !state.turnId &&
      !state.manualCompact &&
      !(await promptReceived(client, root, state.promptId))
    ) {
      updateTurn(run, { dispatched: false });
      ctx.promptHeld();
    }

    if (state.policy.effective?.subagents) await cleanTerminals(client);

    if (state.retained && !state.retained.retiring) {
      await childAgents(run, !!this.options.fullEvents).replayRetained(true);
    }
  }
}

/** A saved reply completes the turn once. Anything else ends it as interrupted. */
function lostTurn(state: ExecutionState) {
  if (state.outcome) return terminalOutput(state.outcome, state.manualCompact);

  if (!state.dispatched) {
    throw new RunError(
      "prompt_held",
      "Codex didn't receive the prompt. Retry the turn to send it.",
    );
  }

  throw new RunError(
    "turn_lost",
    "The service lost track of this Codex turn and stopped it. Send a message to continue.",
  );
}

/**
 * A server still running after a failed stop keeps the execution and its
 * workspace, so a retry checks again without a second SIGTERM. Any other
 * failure is a crash hold.
 */
function stopFailure(state: ExecutionState, cause: unknown) {
  if (state.owner.pid !== undefined && serverRunning(state.owner.pid)) {
    return new RunError(
      "shutdown_unconfirmed",
      "Codex is still running, and the service couldn't confirm it stopped. Retry once it exits.",
    );
  }

  return lostExecution(state, cause);
}

function lostExecution(state: ExecutionState, cause: unknown) {
  return new ExecutionLost(
    String(cause),
    state.outcome?.status === "completed" ? state.outcome.reply : undefined,
  );
}
