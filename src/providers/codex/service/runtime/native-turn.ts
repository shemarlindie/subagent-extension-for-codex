import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import { within } from "../../../../core/service/platform/timeout.ts";
import { slashCommand } from "../../../../core/shared/tasks/conversation/commands.ts";
import { nativeReporting } from "../reporting/calls.ts";
import { ConnectionLost, NativeRequestError } from "./app-server-client.ts";
import { childAgents } from "./child-agents.ts";
import { textInput } from "./commands.ts";
import { dispatchTurn, type Submission } from "./dispatch-turn.ts";
import { trackPatch } from "./file-approvals.ts";
import { finishNativeTurn } from "./finish-turn.ts";
import {
  nativeTurn,
  reconcileTurn,
  turnItems,
  type NativeTurn,
} from "./native-history.ts";
import { openThread } from "./open-thread.ts";
import type { ExecutionState, LaunchSettings } from "./task-server.ts";
import { updateTurn, type ConnectedTurn } from "./turn-context.ts";
import { routeRequests } from "./turn-requests.ts";

export interface CodexTurnSettings extends LaunchSettings {
  discoveryHome: string;
  model: string;
}

/** Subscribes before dispatch so an immediate completion cannot race the start reply. */
export async function runNativeTurn(
  run: ConnectedTurn,
  submission: Submission,
  fullEvents: boolean,
  attached: () => void,
) {
  const { client, ctx, state } = run;
  const checkpoint = ctx.execution;
  // Notifications can be missed while disconnected. Wait for a fresh cumulative read.
  if (state.dispatched) delete state.usage;
  const finished = Promise.withResolvers<NativeTurn>();
  void finished.promise.catch(() => {});

  // A compact has no user-message ID to recover if its turn/started receipt was lost.
  if (state.dispatched && state.manualCompact && !state.turnId) {
    throw new RunError(
      "turn_failed",
      "Codex could not confirm the compaction turn. Check its session before trying again.",
    );
  }

  const compactStarted = Promise.withResolvers<NativeTurn>();
  let terminal: NativeTurn | undefined;

  const identified = Promise.withResolvers<string>();

  const reporting = nativeReporting(ctx, state);
  const children = childAgents(run, fullEvents);

  routeRequests(run, children, identified.promise, reporting);

  const pending: [string, Record<string, unknown>][] = [];

  function observeRoot(method: string, params: Record<string, unknown>) {
    if (method === "turn/completed") {
      const turn = nativeTurn.parse(params.turn);

      if (turn.id === state.turnId) {
        terminal = turn;
        finished.resolve(turn);
      }
    } else if (params.turnId === state.turnId) {
      children.observe(method, params);
    }
  }

  client.onNotification = (method, params) => {
    if (typeof params.threadId !== "string") return;

    const root = params.threadId === state.threadId;
    if (!root && !state.policy.effective?.subagents) return;

    // A child can finish on an earlier root turn while a follow-up owns the subscription.
    if (
      root &&
      method === "item/completed" &&
      typeof params.turnId === "string" &&
      params.turnId !== state.turnId &&
      state.retained?.rootTurns[params.turnId]
    ) {
      children.observe(method, params, undefined, params.turnId);

      return;
    }

    if (trackPatch(state, method, params)) checkpoint.save(state);
    if (!root) return children.notify(params.threadId, method, params);

    if (
      method === "turn/started" &&
      state.manualCompact &&
      state.dispatched &&
      !state.turnId
    ) {
      const turn = nativeTurn.parse(params.turn);
      updateTurn(run, { turnId: turn.id });
      compactStarted.resolve(turn);
    } else if (method === "turn/completed" || params.turnId) {
      if (state.turnId) observeRoot(method, params);
      else pending.push([method, params]);
    }
  };

  const resumeId = state.threadId ?? ctx.task.session_id;

  const thread = await openThread(run, resumeId, reporting.specs).catch(
    (error: unknown) => sessionFailure(state, error),
  );

  const recovering = state.dispatched;
  if (state.retained) await children.reconnect();

  let native = recovering
    ? await reconcileTurn(client, thread.id, state)
    : await dispatchTurn(run, thread, submission, compactStarted.promise);

  identified.resolve(native.id);
  const turnId = native.id;
  if (state.turnId !== turnId) updateTurn(run, { turnId });

  for (const [method, params] of pending.splice(0)) observeRoot(method, params);
  const target = { threadId: thread.id, turnId };
  if (recovering && !state.retained) await children.reconnect();

  native = terminal ?? native;

  if (native.status === "inProgress") {
    attached();
    checkpoint.active();

    const interrupt = () => {
      void within(
        client.request("turn/interrupt", target).then(() => finished.promise),
        "Codex did not interrupt its active turn.",
      ).catch((error) => finished.reject(error));
    };

    ctx.signal.addEventListener("abort", interrupt, { once: true });

    try {
      if (ctx.signal.aborted) interrupt();

      if (
        recovering &&
        ctx.task.pending_steers.some((m) => m.submission === "attempted")
      ) {
        const items = await turnItems(client, thread.id, turnId).catch(
          (error) => {
            if (error instanceof ConnectionLost) throw error;

            // The turn is still running. Final history can settle the pending receipt.
            return [];
          },
        );

        for (const item of items.filter(
          (entry) => entry.type === "userMessage",
        )) {
          if (item.clientId) ctx.steerTaken(item.clientId);
        }
      }

      ctx.acceptSteers((steer) => {
        if (state.manualCompact || slashCommand(steer.text)) return false;

        // Keep unsent steers in order until reconciliation settles the head.
        if (
          ctx.signal.aborted ||
          terminal ||
          !checkpoint.submitting(steer.id)
        ) {
          return true;
        }

        void client
          .request("turn/steer", {
            threadId: thread.id,
            expectedTurnId: turnId,
            clientUserMessageId: steer.id,
            input: textInput(steer.text),
          })
          .catch((error) => {
            if (error instanceof NativeRequestError && error.code === -32600) {
              checkpoint.rejected(steer.id);
            }
          });

        return true;
      });

      native = await client.untilDisconnect(finished.promise);
    } finally {
      ctx.signal.removeEventListener("abort", interrupt);
      checkpoint.closeSteers();
    }
  }

  return finishNativeTurn(run, native, children, thread.id);
}

function sessionFailure(state: ExecutionState, error: unknown): never {
  if (error instanceof ConnectionLost) throw error;

  if (state.retained) {
    throw new ExecutionLost("Codex could not verify the retained session.");
  }

  if (state.dispatched) {
    throw new RunError(
      "turn_reconciliation_held",
      error instanceof Error
        ? error.message
        : "Codex could not verify the session.",
    );
  }

  throw error;
}
