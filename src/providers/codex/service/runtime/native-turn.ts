import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import { slashCommand } from "../../../../core/shared/tasks/conversation/commands.ts";
import {
  readWorkspaceSkills,
  type WorkspaceSkill,
} from "../configuration/workspace-skills.ts";
import { nativeReporting } from "../reporting/calls.ts";
import {
  AppServerClient,
  ConnectionLost,
  NativeRequestError,
} from "./app-server-client.ts";
import { ChildAgents } from "./child-agents.ts";
import { textInput } from "./commands.ts";
import {
  dispatchTurn,
  reconcileTurn,
  type Submission,
} from "./dispatch-turn.ts";
import { trackPatch } from "./file-approvals.ts";
import { finishNativeTurn } from "./finish-turn.ts";
import {
  nativeItem,
  nativeTurn,
  turnItems,
  type NativeTurn,
} from "./native-history.ts";
import { openThread } from "./open-thread.ts";
import { within } from "./protocol-timeout.ts";
import type { CodexRuntimeOptions } from "./provider.ts";
import type { ExecutionState, LaunchSettings } from "./task-server.ts";
import { routeRequests } from "./turn-requests.ts";

export interface CodexTurnSettings extends LaunchSettings {
  model: string;
  permissions: string;
}

/** Subscribes before dispatch so an immediate completion cannot race the start reply. */
export async function runNativeTurn(
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  state: ExecutionState,
  submission: Submission,
  hooks: Pick<CodexRuntimeOptions, "fullEvents" | "request" | "dataDirectory">,
  attached: () => void,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");
  // Notifications can be missed while disconnected. Wait for a fresh cumulative read.
  if (state.dispatched) delete state.usage;
  const finished = Promise.withResolvers<NativeTurn>();
  void finished.promise.catch(() => {});

  verifyCompactionIdentity(state);

  const compactStarted = Promise.withResolvers<NativeTurn>();
  const early = new Map<string, NativeTurn>();

  const identified = Promise.withResolvers<string>();

  const reporting = nativeReporting(ctx, state);
  const children = new ChildAgents(client, state, ctx);

  routeRequests(
    client,
    ctx,
    state,
    children,
    identified.promise,
    reporting,
    hooks.request,
  );

  const activity = children.activity(!!hooks.fullEvents);

  const earlyActivity: [string, Record<string, unknown>][] = [];

  function notify(
    method: string,
    params: Record<string, unknown>,
    origin?: ChildAgentOrigin,
  ) {
    if (method === "item/completed" && typeof params.threadId === "string") {
      const item = nativeItem.parse(params.item);
      children.lifecycle(params.threadId, item);
      activity.completed(item, origin);

      return;
    }

    activity.notify(method, params, origin);
  }

  client.onNotification = (method, params) => {
    if (typeof params.threadId !== "string") return;

    if (params.threadId !== state.threadId) {
      children.notify(method, params, notify);

      return;
    }

    // A child can finish on an earlier root turn while a follow-up owns the subscription.
    if (
      method === "item/completed" &&
      typeof params.turnId === "string" &&
      params.turnId !== state.turnId &&
      state.retained?.rootTurns[params.turnId]
    ) {
      const item = nativeItem.parse(params.item);

      if (item.type === "subAgentActivity") {
        children.lifecycle(params.threadId, item);
        activity.completed(item, undefined, params.turnId);
      }

      return;
    }

    if (trackPatch(state, method, params)) checkpoint.save(state);

    if (
      method === "turn/started" &&
      state.manualCompact &&
      state.dispatched &&
      !state.turnId
    ) {
      const turn = nativeTurn.parse(params.turn);
      state.turnId = turn.id;
      checkpoint.save(state);
      compactStarted.resolve(turn);
    } else if (method === "turn/completed") {
      const turn = nativeTurn.parse(params.turn);
      early.set(turn.id, turn);
      if (turn.id === state.turnId) finished.resolve(turn);
    } else if (params.turnId && params.turnId === state.turnId) {
      notify(method, params);
    } else if (!state.turnId && params.turnId) {
      earlyActivity.push([method, params]);
    }
  };

  const resumeId = state.threadId ?? ctx.task.session_id;

  const { thread, available } = await openThread(
    client,
    ctx,
    options,
    resumeId,
    hooks.dataDirectory,
    reporting.specs,
    !!state.retained,
  ).catch((error: unknown) => sessionFailure(state, error));

  await resolveSubmissionSkills(client, ctx, submission, available);
  state.threadId = thread.id;
  checkpoint.save(state);
  const recovering = state.dispatched;
  if (state.retained) await children.reconnect();

  let native = recovering
    ? await reconcileTurn(client, thread.id, state)
    : await dispatchTurn(
        client,
        { id: thread.id, continuing: !!resumeId },
        state,
        submission,
        ctx.signal,
        (next) => checkpoint.save(next),
        compactStarted.promise,
      );

  identified.resolve(native.id);
  state.turnId = native.id;
  checkpoint.save(state);
  const turnId = native.id;

  for (const [method, params] of earlyActivity) {
    if (params.turnId === turnId) notify(method, params);
  }

  earlyActivity.length = 0;
  const target = { threadId: thread.id, turnId };
  if (recovering && !state.retained) await children.reconnect();

  native = early.get(turnId) ?? native;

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
          early.has(turnId) ||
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

      native =
        early.get(turnId) ??
        (await Promise.race([
          finished.promise,
          client.disconnected.then((error) => {
            throw error;
          }),
        ]));
    } finally {
      ctx.signal.removeEventListener("abort", interrupt);
      checkpoint.closeSteers();
    }
  }

  return finishNativeTurn(client, ctx, state, native, children, activity);
}

function sessionFailure(state: ExecutionState, error: unknown): never {
  if (state.retained && !(error instanceof ConnectionLost)) {
    throw new ExecutionLost("Codex could not verify the retained session.");
  }

  if (state.dispatched && !(error instanceof ConnectionLost)) {
    throw new RunError(
      "turn_reconciliation_held",
      error instanceof Error
        ? error.message
        : "Codex could not verify the session.",
    );
  }

  throw error;
}

async function resolveSubmissionSkills(
  client: AppServerClient,
  ctx: RunContext,
  submission: Submission,
  available?: WorkspaceSkill[],
) {
  if (available) {
    submission.skills = available;
  } else if (submission.command && submission.command !== "compact") {
    submission.skills = (await readWorkspaceSkills(client, ctx.task)).available;
  }
}

function verifyCompactionIdentity(state: ExecutionState) {
  // A compact has no user-message ID to recover if its turn/started receipt was lost.
  if (state.dispatched && state.manualCompact && !state.turnId) {
    throw new RunError(
      "turn_failed",
      "Codex could not confirm the compaction turn. Check its session before trying again.",
    );
  }
}
