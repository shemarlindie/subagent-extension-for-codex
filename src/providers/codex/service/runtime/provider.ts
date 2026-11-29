import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { dirname } from "node:path";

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
import type { Capabilities } from "../../../../core/shared/providers/types.ts";
import type { Task } from "../../../../core/shared/tasks/model.ts";
import { ConnectionLost, type AppServerClient } from "./app-server-client.ts";
import type { NativeItem } from "./native-history.ts";
import {
  runNativeTurn,
  terminalOutput,
  type CodexTurnSettings,
} from "./native-turn.ts";
import {
  executionState,
  TaskServer,
  waitForExit,
  type ExecutionState,
} from "./task-server.ts";

export interface CodexRuntimeOptions {
  socketRoot: string;
  settings(task: Task): Promise<CodexTurnSettings>;
  taskPolicy: ProviderTaskPolicy;
  capabilities: Capabilities;
  item?(ctx: RunContext, item: NativeItem): void;
  request?(
    this: void,
    ctx: RunContext,
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown>;
}

export class CodexProvider implements Provider {
  readonly id = "codex";
  readonly taskPolicy;
  readonly capabilities;
  constructor(private options: CodexRuntimeOptions) {
    this.taskPolicy = options.taskPolicy;
    this.capabilities = options.capabilities;
  }

  async run(ctx: RunContext, prompt: string) {
    if (!ctx.execution || !ctx.task.workspace) {
      throw new Error("Missing task execution context.");
    }

    const settings = await this.options.settings(ctx.task).catch((error) => {
      ctx.promptHeld();
      throw error;
    });

    const key = randomUUID();
    const server = new TaskServer(this.options.socketRoot, key);

    const { model, permissions, approvalPolicy, approvalsReviewer, home } =
      settings;

    const state: ExecutionState = {
      owner: { key },
      policy: { model, permissions, approvalPolicy, approvalsReviewer, home },
      observed: [],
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

    return this.execute(server, ctx, state, prompt);
  }

  async recover(ctx: RunContext, saved: Record<string, unknown>) {
    const state = executionState.parse(saved);
    const server = new TaskServer(this.options.socketRoot, state.owner.key);

    if (state.outcome) {
      // Codex removes the advertised alias on graceful exit. A dangling alias
      // after a hard exit still requires the crash hold.
      ctx.execution?.terminal(state.outcome.completedAt);

      if (await entryExists(server.endpoint)) {
        await retire(server, state);
      } else if (
        state.owner.pid &&
        (await entryExists(dirname(server.endpoint)))
      ) {
        // A removed directory is the service's durable receipt that retirement finished.
        await waitForExit(state.owner.pid).catch((cause) => {
          throw lostExecution(state, cause);
        });
      }

      return terminalOutput(state.outcome);
    }

    if (!state.dispatched) {
      ctx.promptHeld();

      if (await entryExists(dirname(server.endpoint))) {
        await retire(server, state);
      }

      throw new RunError(
        "prompt_held",
        "The service stopped before submitting the prompt.",
      );
    }

    return this.execute(server, ctx, state, "");
  }

  private async execute(
    server: TaskServer,
    ctx: RunContext,
    state: ExecutionState,
    prompt: string,
  ): Promise<TurnOutput> {
    let client: AppServerClient | undefined;
    let held = false;

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          client = await server.connect(state.owner.pid);
        } catch (cause) {
          throw lostExecution(state, cause);
        }

        try {
          return await runNativeTurn(
            client,
            ctx,
            state.policy,
            state,
            prompt,
            this.options,
            () => {
              attempt = 0;
            },
          );
        } catch (error) {
          if (!(error instanceof ConnectionLost)) throw error;
          await client.close();
        }
      }

      throw new RunError(
        "execution_lost",
        "Codex repeatedly lost its connection.",
      );
    } catch (error) {
      if (!state.dispatched) {
        if (!(error instanceof RunError && error.code === "start_rejected")) {
          ctx.promptHeld();
        }
      } else if (
        !state.outcome &&
        error instanceof RunError &&
        [
          "turn_reconciliation_held",
          "turn_identity_uncertain",
          "session_busy",
        ].includes(error.code)
      ) {
        held = true;
        throw new RunError(
          "turn_reconciliation_held",
          error instanceof Error
            ? error.message
            : "Codex could not verify the turn.",
        );
      }

      throw error;
    } finally {
      ctx.execution?.closeSteers();
      if (held) await client?.close();
      else await retire(server, state, client);
    }
  }
}

async function retire(
  server: TaskServer,
  state: ExecutionState,
  client?: AppServerClient,
) {
  try {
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
