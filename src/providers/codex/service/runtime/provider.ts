import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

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
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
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
  TaskServer,
  withTaskServer,
  type LaunchSettings,
} from "./task-server.ts";
import {
  requireExecution,
  type CodexContext,
  type ConnectedTurn,
  type ExecutionState,
} from "./turn-context.ts";

export interface CodexRuntimeOptions {
  /** Where Codex starts for reads without a task folder. A relative CODEX_HOME resolves from here. */
  serviceFolder: string;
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

  readonly retainsExecution = true;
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
      available ? cwd : this.options.serviceFolder,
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

  /** Codex saves generated images in its home, which the task records when its session opens. */
  generatedImages(task: Task) {
    const home = optionsForProvider<z.infer<typeof storedOptions>>(
      task.provider_options,
      "codex",
    ).effective?.home;

    return home && join(home, "generated_images");
  }

  async commands(task: Task) {
    // Slash commands always start a new turn.
    task = { ...task, turn: task.turn + 1 };
    const cwd = task.workspace ?? task.repository;

    const settings = await this.options
      .settings(task, false)
      .catch(commandReadFailed);

    const { project_config, integrations } = storedOptions.parse(
      task.provider_options?.codex,
    );

    const discover = () =>
      withTaskServer(cwd, settings, async (client) => {
        client.verifyDiscoveryHome(settings.discoveryHome);

        return commandList((await readWorkspaceSkills(client, task)).available);
      });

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
    requireExecution(ctx);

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

    const server = new TaskServer();

    const state: ExecutionState = {
      policy: { model: settings.model },
      observed: [],
      baseline: baseline(ctx.task),
      promptId: ctx.execution.submissionId ?? randomUUID(),
      dispatched: false,
    };

    await server.start(settings, ctx.task.workspace).catch(holdPrompt);

    return this.execute(server, ctx, state, {
      text: prompt,
      command: ctx.command,
    });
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
      client = await server.connect();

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
        // Stop the server without asking it to end its turns, then end the turn as lost.
        stopped = true;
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
   * Stops the server. Ending its turns first lets SIGTERM exit at once and end
   * their commands. A clean exit is what proves the workspace safe, so a
   * failure to end the turns is only logged, and any other exit is a crash.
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

    if (root && client) {
      try {
        await this.endTurns({ client, ctx, state }, root);
      } catch (error) {
        logError("provider.turn_stop_failed", error, { thread_id: root });
      }
    }

    await server.retire().catch((cause: unknown) => {
      throw new ExecutionLost(String(cause));
    });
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
      state.dispatched = false;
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
