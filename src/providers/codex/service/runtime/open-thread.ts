import { basename, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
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
import { listEntries } from "./list-entries.ts";
import { threadInfo } from "./native-history.ts";
import {
  executionWorkspace,
  physicalRolloutPath,
  setRootArchived,
  verifySessionHome,
} from "./session-root.ts";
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
  client: AppServerClient,
  ctx: RunContext,
  options: ExecutionState["policy"],
  threadId: string | undefined,
  dataDirectory: string,
  retained: boolean,
) {
  if (threadId) verifySessionHome(ctx.task, client.home);

  if (threadId && options.effective) {
    const loaded = await listEntries(client, "thread/loaded/list", z.string());

    if (retained && !loaded.includes(threadId)) {
      throw new ExecutionLost("Codex no longer owns the retained root.");
    }

    if (loaded.includes(threadId)) {
      return {
        effective: options.effective,
        config: undefined,
        available: undefined,
        limited: undefined,
      };
    }
  }

  // An unloaded thread needs fresh scoped overrides, including on the original server.
  return threadPolicy(client, ctx, options, dataDirectory);
}

/** Verify the native session and checkpoint its identity, effective policy and notice together. */
export async function openThread(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState,
  checkpoint: NonNullable<RunContext["execution"]>,
  threadId: string | undefined,
  dataDirectory: string,
  dynamicTools: Record<string, unknown>[],
) {
  const { effective, config, available, limited } = await policyForServer(
    client,
    ctx,
    state.policy,
    threadId,
    dataDirectory,
    !!state.retained,
  );

  const { permissions, approvalsReviewer, model, approvalPolicy } = effective;

  const params = {
    model,
    permissions,
    config,
    modelProvider: "openai",
    approvalPolicy,
    approvalsReviewer,
    cwd: await executionWorkspace(ctx.task),
    developerInstructions: workerInstructions(
      ctx.task,
      "Use request_user_input when available for questions. Follow the configured Codex permission profile and native approval flow for tool execution.",
      codexReportingPrompt,
    ),
    threadId,
  };

  const resume = () =>
    client.request("thread/resume", {
      ...(config ? params : { threadId }),
      excludeTurns: true,
    });

  try {
    const result = session.parse(
      threadId
        ? await resume().catch(async (error: unknown) => {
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
        : await client.request("thread/start", {
            ...params,
            dynamicTools: effective.subagents
              ? [...dynamicTools, childResultTool]
              : dynamicTools,
          }),
    );

    if (result.approvalsReviewer !== approvalsReviewer) {
      throw new Error(
        "Codex selected a different approval reviewer. Check the managed policy for this model.",
      );
    }

    if (
      result.cwd !== params.cwd ||
      result.thread.cwd !== params.cwd ||
      result.model !== model ||
      (effective.effort && result.reasoningEffort !== effective.effort) ||
      result.activePermissionProfile.id !== permissions ||
      !isDeepStrictEqual(result.approvalPolicy, params.approvalPolicy) ||
      (threadId && result.thread.id !== threadId)
    ) {
      throw new Error("Codex returned different effective task settings.");
    }

    const verified = {
      threadId: result.thread.id,
      policy: { ...state.policy, effective },
    };

    checkpoint.save({ ...state, ...verified }, () => {
      recordSession(ctx, client, result.thread, threadId);

      // A loaded thread already has its verified policy in this checkpoint.
      if (config) {
        ctx.sessionOption("effective", {
          home: client.home,
          permission_profile: effective.mode,
          model: result.model,
          effort: result.reasoningEffort ?? undefined,
          subagents: effective.subagents,
        });

        if (limited) ctx.emit("agent.limited", limited);
      }
    });

    Object.assign(state, verified);

    if (limited) {
      const { setting, requested, effective } = limited;

      logEvent("info", "provider.settings_limited", {
        setting,
        requested,
        effective,
      });
    }

    return { thread: result.thread, available };
  } catch (error) {
    if (error instanceof NativeRequestError && error.code === -32600) {
      if (error.message.includes("already has an active writer")) {
        throw new RunError("session_busy", conflict);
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
  }
}
