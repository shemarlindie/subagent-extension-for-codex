import { basename, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import {
  ExecutionLost,
  RunError,
} from "../../../../core/service/features/providers/run-error.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { workerInstructions } from "../../../../core/service/features/providers/worker-instructions.ts";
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
import { setRootArchived } from "./session-root.ts";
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
      };
    }
  }

  // An unloaded thread needs fresh scoped overrides, including on the original server.
  const { config, available, ...effective } = await threadPolicy(
    client,
    ctx,
    options,
    dataDirectory,
  );

  return { effective, config, available };
}

function recordEffectiveOptions(
  ctx: RunContext,
  options: ExecutionState["policy"],
  effective: NonNullable<ExecutionState["policy"]["effective"]>,
  result: z.infer<typeof session>,
) {
  if (!isDeepStrictEqual(options.effective, effective)) {
    ctx.sessionOption("effective", {
      permission_profile: effective.mode,
      model: result.model,
      effort: result.reasoningEffort ?? undefined,
      subagents: effective.subagents,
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
  dynamicTools: Record<string, unknown>[],
  retained: boolean,
) {
  // A loaded thread keeps its original config on reconnect. A new server resolves fresh layers.
  const { effective, config, available } = await policyForServer(
    client,
    ctx,
    options,
    threadId,
    dataDirectory,
    retained,
  );

  const { permissions, approvalsReviewer, model, approvalPolicy } = effective;

  const params = {
    model,
    permissions,
    config,
    modelProvider: "openai",
    approvalPolicy,
    approvalsReviewer,
    cwd: ctx.task.workspace,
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

            await setRootArchived(client, ctx.task, options.home, false);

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

    recordEffectiveOptions(ctx, options, effective, result);
    recordSession(ctx, options.home, result.thread, threadId);

    return { thread: result.thread, available };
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
