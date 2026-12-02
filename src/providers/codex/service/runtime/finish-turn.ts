import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { turnActivity } from "../reporting/activity.ts";
import { turnUsage } from "../reporting/usage.ts";
import {
  ConnectionLost,
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import type { ChildAgents } from "./child-agents.ts";
import {
  turnItems,
  type NativeItem,
  type NativeTurn,
} from "./native-history.ts";
import { awaitRetirement, ownedWork } from "./retained-execution.ts";
import { settleChildren } from "./settle-children.ts";
import type { ExecutionState } from "./task-server.ts";

/** Publish a completed root and retain its original owner while native work drains. */
export async function finishNativeTurn(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState,
  native: NativeTurn,
  children: ChildAgents,
  activity: ReturnType<typeof turnActivity>,
) {
  const checkpoint = ctx.execution;

  if (!state.threadId || !checkpoint) {
    throw new Error("Missing execution checkpoint.");
  }

  // Native completion timestamps have second precision. Duration preserves short turns.
  const completedAt =
    Math.min(
      Date.now(),
      Math.max(
        (native.completedAt ?? 0) * 1000,
        (state.dispatchedAt ?? 0) + (native.durationMs ?? 0),
      ),
    ) || Date.now();

  const successful = native.status === "completed" && !ctx.signal.aborted;

  if (
    successful &&
    state.policy.effective?.subagents &&
    (state.retained || (await ownedWork(client, state.threadId, true)))
  ) {
    state.retained ??= { rootTurns: {}, children: [] };
    state.retained.rootTurns[native.id] = ctx.task.turn;
    checkpoint.active();
  } else {
    checkpoint.terminal(completedAt);
    await settleChildren(client, state.threadId);
  }

  const items = await readFinalItems(
    client,
    ctx,
    state,
    native,
    completedAt,
    children,
    activity,
  );

  await children.replay(items, activity);

  const outcome =
    state.outcome ??
    recordOutcome(ctx, state, native, items, activity, completedAt, successful);

  const output = terminalOutput(outcome, state.manualCompact);

  if (successful && state.retained) {
    return (
      (await awaitRetirement(client, ctx, state, (retiring) =>
        children.replayRetained(activity, retiring),
      )) ?? output
    );
  }

  return output;
}

async function readFinalItems(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState,
  native: NativeTurn,
  completedAt: number,
  children: ChildAgents,
  activity: ReturnType<typeof turnActivity>,
) {
  if (!state.threadId) throw new Error("Missing thread.");

  try {
    return await turnItems(client, state.threadId, native.id);
  } catch (error) {
    if (error instanceof ConnectionLost) throw error;
    await settleChildren(client, state.threadId);
    // Known children may still have recoverable edits.
    children.missingHistory();
    await children.replay([], activity);

    if (
      !(error instanceof NativeRequestError) ||
      !ctx.task.pending_steers.some((m) => m.submission === "attempted")
    ) {
      throw error;
    }

    // The owner proved the turn ended. Leave attempted steers for a user decision.
    state.outcome = {
      status: "failed",
      completedAt,
      reply: "",
      error:
        native.error?.message ??
        "Codex finished, but its final history could not be read.",
    };

    saveOutcome(ctx, state, native);

    throw new RunError("turn_failed", state.outcome.error);
  }
}

function recordOutcome(
  ctx: RunContext,
  state: ExecutionState,
  native: NativeTurn,
  items: NativeItem[],
  activity: ReturnType<typeof turnActivity>,
  completedAt: number,
  successful: boolean,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");
  for (const item of items) activity.completed(item);

  for (const pending of [...ctx.task.pending_steers]) {
    checkpoint.rejected(pending.id);
  }

  const unconfirmed =
    state.manualCompact &&
    native.status === "completed" &&
    !items.some((item) => item.type === "contextCompaction");

  state.outcome = {
    status: unconfirmed ? "failed" : native.status,
    completedAt,
    error: unconfirmed
      ? "Codex finished without confirming compaction."
      : native.error?.message,
    reply: items
      .filter(
        (item) => item.type === "agentMessage" && item.phase === "final_answer",
      )
      .map((item) => item.text)
      .join("\n\n"),
  };

  const outcome = state.outcome;

  const publish =
    state.retained && successful && outcome.status === "completed"
      ? () =>
          checkpoint.publishRoot(
            terminalOutput(outcome, state.manualCompact),
            completedAt,
          )
      : undefined;

  saveOutcome(ctx, state, native, publish);

  return outcome;
}

function saveOutcome(
  ctx: RunContext,
  state: ExecutionState,
  native: NativeTurn,
  publish?: () => void,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");

  checkpoint.save(state, () => {
    if (state.usage) {
      ctx.sessionOption("token_usage", {
        thread_id: state.threadId,
        total: state.usage,
        through_turn: ctx.task.turn,
      });
    }

    ctx.emit("agent.completed", {
      duration_ms: native.durationMs ?? undefined,
      usage: turnUsage(state),
      is_error: state.outcome?.status === "failed",
    });

    publish?.();
  });
}

export function terminalOutput(
  outcome: NonNullable<ExecutionState["outcome"]>,
  compact?: true,
) {
  if (outcome.status !== "completed") {
    throw new RunError(
      outcome.status === "interrupted" ? "turn_interrupted" : "turn_failed",
      outcome.error ?? "Codex turn " + outcome.status,
    );
  }

  return compact
    ? { reply: "", commandOutput: true as const }
    : { reply: outcome.reply };
}
