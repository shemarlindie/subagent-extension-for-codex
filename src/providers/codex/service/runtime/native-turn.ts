import { basename, relative, sep } from "node:path";

import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { AppServerClient, NativeRequestError } from "./app-server-client.ts";
import {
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
      await client.request(threadId ? "thread/resume" : "thread/start", params),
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
      state.observed.push(item.id);
      checkpoint.save(state, () => hooks.item?.(ctx, item));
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

  const thread = await openThread(
    client,
    ctx,
    options,
    state.threadId ?? ctx.task.session_id,
  );

  state.threadId = thread.id;
  checkpoint.save(state);
  let native: NativeTurn;

  if (state.dispatched) {
    const tracked = await trackedTurn(client, thread.turns, state);

    if (!tracked) {
      throw new RunError(
        "turn_identity_uncertain",
        "Codex has not confirmed the original turn.",
      );
    }

    native = tracked;
  } else {
    if (thread.turns.some((turn) => turn.status === "inProgress")) {
      throw new RunError("session_busy", conflict);
    }

    ctx.signal.throwIfAborted();
    state.dispatched = true;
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

      ctx.acceptSteers((steer) => {
        if (ctx.signal.aborted || early.has(turnId)) return false;
        if (!checkpoint.submitting(steer.id)) return true;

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
      // Keep dispatched steers pending until terminal history resolves them.
      ctx.acceptSteers(() => true);
    }
  }

  const items = await turnItems(client, thread.id, turnId);
  for (const item of items) observe(item);

  for (const pending of [...ctx.task.pending_steers]) {
    checkpoint.rejected(pending.id);
  }

  ctx.acceptSteers(() => false);

  checkpoint.terminal(
    native.completedAt == null ? undefined : native.completedAt * 1000,
  );

  if (native.status !== "completed") {
    throw new RunError(
      native.status === "interrupted" ? "turn_interrupted" : "turn_failed",
      native.error?.message ?? "Codex turn " + native.status,
    );
  }

  return {
    reply: items
      .filter(
        (item) => item.type === "agentMessage" && item.phase === "final_answer",
      )
      .map((item) => item.text)
      .join("\n\n"),
  };
}
