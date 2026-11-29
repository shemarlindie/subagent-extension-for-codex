import { basename, relative, sep } from "node:path";

import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import {
  AppServerClient,
  ConnectionLost,
  NativeRequestError,
} from "./app-server-client.ts";
import {
  listTurns,
  nativeItem,
  nativeTurn,
  threadInfo,
  trackedTurn,
  turnItems,
  type NativeItem,
  type NativeTurn,
} from "./native-history.ts";
import { within } from "./protocol-timeout.ts";
import type { CodexRuntimeOptions } from "./provider.ts";
import type { ExecutionState, LaunchSettings } from "./task-server.ts";

export interface CodexTurnSettings extends LaunchSettings {
  model: string;
  permissions: string;
  approvalPolicy: string;
  approvalsReviewer: string;
}

const session = z.object({
  thread: threadInfo,
  cwd: z.string(),
  model: z.string(),
  activePermissionProfile: z.object({ id: z.string() }),
  approvalPolicy: z.unknown(),
  approvalsReviewer: z.string(),
});

const input = (text: string) => [{ type: "text", text, text_elements: [] }];

const conflict =
  "This session is open in another Codex client. Close it there, then retry.";

function recordSession(
  ctx: RunContext,
  home: string,
  thread: z.infer<typeof threadInfo>,
  threadId?: string,
) {
  const { id, path } = thread;
  if (!path) throw new Error("Codex did not return a session state reference.");
  const ref = relative(home, path);

  if (
    !ref.startsWith("sessions" + sep) ||
    !basename(ref).endsWith(id + ".jsonl") ||
    (threadId &&
      ctx.task.session_state_ref &&
      ctx.task.session_state_ref !== path)
  ) {
    throw new Error("Codex returned an unexpected session state reference.");
  }

  ctx.session(id, path);
}

async function openThread(
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  threadId?: string,
) {
  const { model, permissions, approvalPolicy, approvalsReviewer } = options;

  const params = {
    model,
    permissions,
    approvalPolicy,
    approvalsReviewer,
    cwd: ctx.task.workspace,
    threadId,
  };

  try {
    const result = session.parse(
      threadId
        ? await client.request("thread/resume", {
            ...params,
            excludeTurns: true,
          })
        : await client.request("thread/start", params),
    );

    if (
      result.cwd !== params.cwd ||
      result.thread.cwd !== params.cwd ||
      result.model !== model ||
      result.activePermissionProfile.id !== permissions ||
      result.approvalPolicy !== approvalPolicy ||
      result.approvalsReviewer !== approvalsReviewer ||
      (threadId && result.thread.id !== threadId)
    ) {
      throw new Error("Codex returned different effective task settings.");
    }

    recordSession(ctx, options.home, result.thread, threadId);

    return result.thread;
  } catch (error) {
    if (error instanceof NativeRequestError && error.code === -32600) {
      if (error.message.includes("already has an active writer")) {
        throw new RunError("session_busy", conflict);
      }

      if (
        threadId &&
        error.message === "no rollout found for thread id " + threadId
      ) {
        throw new RunError(
          "session_missing",
          "The saved Codex session is missing.",
        );
      }
    }

    throw error;
  }
}

/** Subscribes before dispatch so an immediate completion cannot race the start reply. */
export async function runNativeTurn(
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  state: ExecutionState,
  prompt: string,
  hooks: Pick<CodexRuntimeOptions, "item" | "request">,
  attached: () => void,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");
  const finished = Promise.withResolvers<NativeTurn>();
  void finished.promise.catch(() => {});
  const early = new Map<string, NativeTurn>();

  const identified = Promise.withResolvers<string>();
  if (state.turnId) identified.resolve(state.turnId);

  client.onRequest = async (method, params) => {
    if (!hooks.request || params.threadId !== state.threadId) {
      throw new Error("Unexpected thread request.");
    }

    const turnId = await Promise.race([
      identified.promise,
      client.disconnected.then(() => undefined),
    ]);

    if (!turnId || params.turnId !== turnId) {
      throw new Error("Unexpected turn request.");
    }

    return hooks.request(ctx, method, params);
  };

  const observe = (item: NativeItem) => {
    if (item.type === "userMessage" && item.clientId) {
      ctx.steerTaken(item.clientId);
    }

    if (hooks.item && !state.observed.includes(item.id)) {
      const observed = [...state.observed, item.id];
      checkpoint.save({ ...state, observed }, () => hooks.item?.(ctx, item));
      state.observed = observed;
    }
  };

  client.onNotification = (method, params) => {
    if (params.threadId !== state.threadId) return;

    if (method === "turn/completed") {
      const turn = nativeTurn.parse(params.turn);
      early.set(turn.id, turn);
      if (turn.id === state.turnId) finished.resolve(turn);
    } else if (
      method === "item/completed" &&
      state.turnId &&
      params.turnId === state.turnId
    ) {
      observe(nativeItem.parse(params.item));
    }
  };

  const resumeId = state.threadId ?? ctx.task.session_id;

  const thread = await openThread(client, ctx, options, resumeId).catch(
    (error) => {
      if (state.dispatched && !(error instanceof ConnectionLost)) {
        throw new RunError(
          "turn_reconciliation_held",
          error instanceof Error
            ? error.message
            : "Codex could not verify the session.",
        );
      }

      throw error;
    },
  );

  state.threadId = thread.id;
  checkpoint.save(state);
  let native: NativeTurn;

  const recovering = state.dispatched;

  if (recovering) {
    const { found: tracked, turns } = await trackedTurn(
      client,
      thread.id,
      state,
    ).catch((error) => {
      if (error instanceof ConnectionLost) throw error;
      throw new RunError(
        "turn_reconciliation_held",
        error instanceof Error
          ? error.message
          : "Codex could not read the original turn.",
      );
    });

    if (!tracked) {
      throw new RunError(
        "turn_reconciliation_held",
        "Codex has not confirmed the original turn.",
      );
    }

    if (
      turns.some(
        (turn) => turn.id !== tracked.id && turn.status === "inProgress",
      )
    ) {
      throw new RunError("turn_reconciliation_held", conflict);
    }

    native = tracked;
  } else {
    if (
      resumeId &&
      (await listTurns(client, thread.id)).some(
        (turn) => turn.status === "inProgress",
      )
    ) {
      throw new RunError("session_busy", conflict);
    }

    ctx.signal.throwIfAborted();
    state.dispatched = true;
    state.dispatchedAt = Date.now();
    checkpoint.save(state);

    const start = await client
      .request("turn/start", {
        threadId: thread.id,
        input: input(prompt),
        clientUserMessageId: state.promptId,
        effort:
          ctx.task.reasoning_effort === "default"
            ? undefined
            : ctx.task.reasoning_effort,
      })
      .catch((error) => {
        if (error instanceof NativeRequestError) {
          state.dispatched = false;
          checkpoint.save(state);
          throw new RunError("start_rejected", error.message);
        }

        throw error;
      });

    native = z.object({ turn: nativeTurn }).parse(start).turn;
  }

  identified.resolve(native.id);
  state.turnId = native.id;
  checkpoint.save(state);
  const turnId = native.id;
  const target = { threadId: thread.id, turnId };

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

        for (const item of items) observe(item);
      }

      ctx.acceptSteers((steer) => {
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
            input: input(steer.text),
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

  return finishNativeTurn(client, ctx, state, native, observe);
}

async function finishNativeTurn(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState,
  native: NativeTurn,
  observe: (item: NativeItem) => void,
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

  checkpoint.terminal(completedAt);
  let items: NativeItem[];

  try {
    items = await turnItems(client, state.threadId, native.id);
  } catch (error) {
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

    checkpoint.save(state);

    return terminalOutput(state.outcome);
  }

  for (const item of items) observe(item);

  for (const pending of [...ctx.task.pending_steers]) {
    checkpoint.rejected(pending.id);
  }

  state.outcome = {
    status: native.status,
    completedAt,
    error: native.error?.message,
    reply: items
      .filter(
        (item) => item.type === "agentMessage" && item.phase === "final_answer",
      )
      .map((item) => item.text)
      .join("\n\n"),
  };

  checkpoint.save(state);

  return terminalOutput(state.outcome);
}

export function terminalOutput(
  outcome: NonNullable<ExecutionState["outcome"]>,
) {
  if (outcome.status !== "completed") {
    throw new RunError(
      outcome.status === "interrupted" ? "turn_interrupted" : "turn_failed",
      outcome.error ?? "Codex turn " + outcome.status,
    );
  }

  return { reply: outcome.reply };
}
