import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import { turnUsage } from "../reporting/usage.ts";
import { ConnectionLost, NativeRequestError } from "./app-server-client.ts";
import type { ChildAgents } from "./child-agents.ts";
import {
  finalAnswer,
  turnItems,
  type NativeItem,
  type NativeTurn,
} from "./native-history.ts";
import { awaitRetirement, ownedWork } from "./retained-execution.ts";
import { settleTurns } from "./settle-turns.ts";
import type { ExecutionState } from "./task-server.ts";
import type { ConnectedTurn } from "./turn-context.ts";

/** Publish a completed root and retain its original owner while native work drains. */
export async function finishNativeTurn(
  run: ConnectedTurn,
  native: NativeTurn,
  children: ChildAgents,
  threadId: string,
) {
  const { client, ctx, state } = run;
  const checkpoint = ctx.execution;

  // Native completion timestamps have second precision. Duration preserves short turns.
  const completedAt =
    Math.min(
      Date.now(),
      Math.max(
        (native.completedAt ?? 0) * 1000,
        (state.dispatchedAt ?? 0) + (native.durationMs ?? 0),
      ),
    ) || Date.now();

  const retain =
    native.status === "completed" &&
    !ctx.signal.aborted &&
    !!state.policy.effective?.subagents &&
    (state.retained !== undefined || (await ownedWork(client, threadId, true)));

  if (retain) {
    state.retained ??= { rootTurns: {}, children: [] };
    state.retained.rootTurns[native.id] = ctx.task.turn;
  } else {
    checkpoint.terminal(completedAt);
    await settleTurns(client, threadId);
  }

  const turn = { ...run, native, children, completedAt };
  const outcome = await recordOutcome(turn, threadId);
  const output = terminalOutput(outcome, state.manualCompact);

  if (!retain) return output;

  return (await awaitRetirement(run, children.replayRetained)) ?? output;
}

interface FinishedTurn extends ConnectedTurn {
  native: NativeTurn;
  children: ChildAgents;
  completedAt: number;
}

async function recordOutcome(turn: FinishedTurn, threadId: string) {
  const { client, ctx, state, native, children, completedAt } = turn;
  let items: NativeItem[] | undefined;

  try {
    items = await turnItems(client, threadId, native.id);
  } catch (error) {
    if (error instanceof ConnectionLost) throw error;
    await settleTurns(client, threadId);
    children.missingHistory();
    await children.replay([]);

    if (
      !(error instanceof NativeRequestError) ||
      !ctx.task.pending_steers.some((m) => m.submission === "attempted")
    ) {
      throw error;
    }
  }

  if (items) {
    await children.replay(items);
    for (const item of items) children.activity.completed(item);

    for (const pending of [...ctx.task.pending_steers]) {
      ctx.execution.rejected(pending.id);
    }
  }

  const outcome = nativeOutcome(
    native,
    items,
    completedAt,
    state.manualCompact,
  );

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
    is_error: outcome.status === "failed",
  });

  // The reply shows before the server stops, which can fail, or before its
  // children finish. A restart then completes the turn.
  if (outcome.status === "completed" && !ctx.signal.aborted) {
    ctx.execution.publishRoot(
      terminalOutput(outcome, state.manualCompact),
      completedAt,
    );
  }

  state.outcome = outcome;

  return outcome;
}

/** The turn's result from its final history, which is missing when unreadable. */
function nativeOutcome(
  native: NativeTurn,
  items: NativeItem[] | undefined,
  completedAt: number,
  manualCompact?: true,
): NonNullable<ExecutionState["outcome"]> {
  if (!items) {
    return {
      status: "failed",
      completedAt,
      error:
        native.error?.message ??
        "Codex finished, but its final history could not be read.",
      reply: "",
    };
  }

  const unconfirmed =
    manualCompact &&
    native.status === "completed" &&
    !items.some((item) => item.type === "contextCompaction");

  return {
    status: unconfirmed ? "failed" : native.status,
    completedAt,
    error: unconfirmed
      ? "Codex finished without confirming compaction."
      : native.error?.message,
    reply: finalAnswer(items),
  };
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
