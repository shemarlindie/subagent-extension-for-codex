import { basename, relative, sep } from "node:path";

import { z } from "zod";

import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import { workerInstructions } from "../../../../core/service/features/providers/worker-instructions.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { threadPolicy } from "../configuration/permissions.ts";
import { codexReportingPrompt } from "../reporting/calls.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import { childResultTool } from "./child-result.ts";
import { sessionConflict, threadInfo } from "./native-history.ts";
import {
  executionWorkspace,
  physicalRolloutPath,
  setRootArchived,
  verifySessionHome,
} from "./session-root.ts";
import type { CodexContext, ConnectedTurn } from "./turn-context.ts";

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

function recordSession(
  ctx: CodexContext,
  client: AppServerClient,
  thread: z.infer<typeof threadInfo>,
  threadId?: string,
) {
  const { id } = thread;

  if (!thread.path) {
    throw new Error("Codex did not return a session state reference.");
  }

  const path = physicalRolloutPath(client, thread.path);
  const ref = relative(client.home, path);

  if (
    !ref.startsWith("sessions" + sep) ||
    !basename(ref).endsWith(id + ".jsonl") ||
    (threadId &&
      ctx.task.session_state_ref &&
      ctx.task.session_state_ref !== path)
  ) {
    throw new Error("Codex returned an unexpected session state reference.");
  }

  if (
    !threadId &&
    optionsForProvider(ctx.task.provider_options, "codex").context_usage
  ) {
    ctx.sessionOption("context_usage", undefined);
  }

  ctx.session(id, path);
}

async function policyForServer(
  { client, ctx, state }: ConnectedTurn,
  threadId?: string,
) {
  if (threadId) verifySessionHome(ctx.task, client.home);
  const { effective } = state.policy;

  if (
    threadId &&
    effective &&
    (await client.loadedThreads()).includes(threadId)
  ) {
    return { effective };
  }

  if (state.retained) {
    throw new ExecutionLost("Codex no longer owns the retained root.");
  }

  // An unloaded thread needs current task settings, including on the original server.
  const fresh = await threadPolicy(client, ctx, state.policy);

  return { effective: fresh.effective, fresh };
}

/** Verify the native session and record its identity, effective policy and notice. */
export async function openThread(
  run: ConnectedTurn,
  threadId: string | undefined,
  dynamicTools: Record<string, unknown>[],
) {
  const { client, ctx, state } = run;

  const { effective, fresh } = await policyForServer(run, threadId);
  const { permissions, approvalsReviewer, model, approvalPolicy } = effective;
  const cwd = await executionWorkspace(ctx.task);

  const params = fresh
    ? {
        model,
        permissions,
        config: fresh.config,
        modelProvider: "openai",
        approvalPolicy,
        approvalsReviewer,
        cwd,
        developerInstructions: workerInstructions(
          ctx.task,
          "Use request_user_input when available for questions. Follow the configured Codex permission profile and native approval flow for tool execution.",
          codexReportingPrompt,
        ),
      }
    : {};

  const resume = () =>
    client.request("thread/resume", {
      ...params,
      threadId,
      excludeTurns: true,
    });

  const opened = threadId
    ? resume().catch(async (error: unknown) => {
        if (
          !(error instanceof NativeRequestError) ||
          error.code !== -32600 ||
          !error.message.startsWith(`session ${threadId} is archived`) ||
          threadId !== ctx.task.session_id
        ) {
          throw error;
        }

        await setRootArchived(client, ctx.task, false);

        return resume();
      })
    : client.request("thread/start", {
        ...params,
        dynamicTools: effective.subagents
          ? [...dynamicTools, childResultTool]
          : dynamicTools,
      });

  const result = session.parse(
    await opened.catch((error: unknown) => {
      if (error instanceof NativeRequestError && error.code === -32600) {
        if (error.message.includes("already has an active writer")) {
          throw new RunError("session_busy", sessionConflict);
        }

        if (
          ctx.task.session_state_ref &&
          error.message === "no rollout found for thread id " + threadId
        ) {
          throw new RunError(
            "session_missing",
            "The saved Codex session is missing.",
          );
        }
      }

      throw error;
    }),
  );

  if (result.approvalsReviewer !== approvalsReviewer) {
    throw new Error(
      "Codex selected a different approval reviewer. Check the managed policy for this model.",
    );
  }

  if (
    result.cwd !== cwd ||
    result.thread.cwd !== cwd ||
    result.model !== model ||
    (effective.effort && result.reasoningEffort !== effective.effort) ||
    result.activePermissionProfile.id !== permissions ||
    result.approvalPolicy !== approvalPolicy ||
    (threadId && result.thread.id !== threadId)
  ) {
    throw new Error("Codex returned different effective task settings.");
  }

  recordSession(ctx, client, result.thread, threadId);

  // A loaded thread already has its verified policy in this execution.
  if (fresh) {
    // The notice goes first. If it fails to save, the stored settings still
    // differ and the next thread reports it again.
    if (fresh.limited) ctx.emit("agent.limited", fresh.limited);

    ctx.sessionOption("effective", {
      home: client.home,
      permission_profile: effective.mode,
      model: result.model,
      effort: result.reasoningEffort ?? undefined,
      subagents: effective.subagents,
    });
  }

  state.threadId = result.thread.id;
  state.policy = { ...state.policy, effective };

  if (fresh?.limited) {
    const { setting, requested, effective } = fresh.limited;

    logEvent("info", "provider.settings_limited", {
      setting,
      requested,
      effective,
    });
  }

  return {
    id: result.thread.id,
    continuing: !!threadId,
    available: fresh?.available,
  };
}
