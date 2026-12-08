import { basename, relative, sep } from "node:path";

import { z } from "zod";

import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import { workerInstructions } from "../../../../core/service/features/providers/worker-instructions.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { workspaceRoots } from "../configuration/managed-policy.ts";
import { threadPolicy } from "../configuration/permissions.ts";
import { codexReportingPrompt } from "../reporting/calls.ts";
import {
  NativeRequestError,
  type AppServerClient,
} from "./app-server-client.ts";
import { childResultTool } from "./child-result.ts";
import { listPages } from "./list-entries.ts";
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

const project = z.object({
  id: z.string(),
  roots: z.array(z.object({ path: z.string() })),
});

/**
 * The native project rooted at the task's repository. Codex Desktop keeps a
 * chat with this assignment under the project when it opens the chat.
 */
async function projectFor(client: AppServerClient, repository: string) {
  for await (const page of listPages(client, "project/list", project)) {
    const match = page.find(({ roots }) =>
      roots.some(({ path }) => path === repository),
    );

    if (match) return match.id;
  }

  return undefined;
}

/** The session's rollout path, checked against the Codex home and any saved session. */
function sessionPath(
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

  return path;
}

/**
 * Stores the settings a new thread runs with and reports any new reduction.
 * The notice goes first. If it fails to save, the stored settings still differ
 * and the next thread reports it again.
 */
function recordPolicy(
  ctx: CodexContext,
  home: string,
  { effective, limited }: Awaited<ReturnType<typeof threadPolicy>>,
  result: z.infer<typeof session>,
) {
  if (limited) {
    ctx.emit("agent.limited", limited);
    const { setting, requested } = limited;

    logEvent("info", "provider.settings_limited", {
      setting,
      requested,
      effective: limited.effective,
    });
  }

  ctx.sessionOption("effective", {
    home,
    permission_profile: effective.mode,
    model: result.model,
    effort: result.reasoningEffort ?? undefined,
    subagents: effective.subagents,
  });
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
        runtimeWorkspaceRoots: workspaceRoots(
          effective,
          cwd,
          ctx.visuals.staging,
        ),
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
        projectId: await projectFor(client, ctx.task.repository),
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

  const path = sessionPath(ctx, client, result.thread, threadId);
  // A loaded thread already has its verified policy in this execution.
  if (fresh) recordPolicy(ctx, client.home, fresh, result);

  // The session goes last, so a saved session always has the home that
  // verifies it. A new thread that fails before this is replaced next time.
  if (
    !threadId &&
    optionsForProvider(ctx.task.provider_options, "codex").context_usage
  ) {
    ctx.sessionOption("context_usage", undefined);
  }

  ctx.session(result.thread.id, path);

  state.threadId = result.thread.id;
  state.policy = { ...state.policy, effective };

  return {
    id: result.thread.id,
    continuing: !!threadId,
    available: fresh?.available,
  };
}
