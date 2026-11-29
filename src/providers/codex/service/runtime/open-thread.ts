import { basename, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { threadPolicy } from "../configuration/permissions.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import { threadInfo } from "./native-history.ts";
import type { ExecutionState } from "./task-server.ts";

const session = z.object({
  thread: threadInfo,
  cwd: z.string(),
  model: z.string(),
  modelProvider: z.literal("openai"),
  reasoningEffort: z.string().nullish(),
  activePermissionProfile: z.object({ id: z.string() }),
  approvalPolicy: z.unknown(),
  approvalsReviewer: z.string(),
});

export const conflict =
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

async function policyForServer(
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  threadId: string | undefined,
  dataDirectory: string,
) {
  if (threadId && options.effective) {
    const loaded = await listEntries(client, "thread/loaded/list", z.string());

    if (loaded.includes(threadId)) {
      return { effective: options.effective, config: undefined };
    }
  }

  // An unloaded thread needs fresh scoped overrides, including on the original server.
  const { config, ...effective } = await threadPolicy(
    client,
    ctx,
    options,
    dataDirectory,
  );

  return { effective, config };
}

function recordEffectiveOptions(
  ctx: RunContext,
  options: ExecutionState["policy"],
  effective: NonNullable<ExecutionState["policy"]["effective"]>,
  result: z.infer<typeof session>,
) {
  // Keep the turn's original public settings when reloading its history after a disconnect.
  if (!options.effective) {
    ctx.sessionOption("effective", {
      permission_profile: effective.mode,
      model: result.model,
      effort: result.reasoningEffort ?? undefined,
      subagents: effective.child,
      approvals:
        effective.approvalPolicy === "never"
          ? "No approvals"
          : "One-time rule decisions",
    });
  }

  options.effective = effective;
}

export async function openThread(
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  threadId: string | undefined,
  dataDirectory: string,
) {
  // A loaded thread keeps its original config on reconnect. A new server resolves fresh layers.
  const { effective, config } = await policyForServer(
    client,
    ctx,
    options,
    threadId,
    dataDirectory,
  );

  const { permissions, approvalsReviewer } = options;
  const { model, approvalPolicy } = effective;

  const params = {
    model,
    permissions,
    config,
    modelProvider: "openai",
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
      (effective.effort && result.reasoningEffort !== effective.effort) ||
      result.activePermissionProfile.id !== permissions ||
      !isDeepStrictEqual(result.approvalPolicy, params.approvalPolicy) ||
      result.approvalsReviewer !== approvalsReviewer ||
      (threadId && result.thread.id !== threadId)
    ) {
      throw new Error("Codex returned different effective task settings.");
    }

    recordEffectiveOptions(ctx, options, effective, result);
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
