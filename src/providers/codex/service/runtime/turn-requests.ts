import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { nativeReporting } from "../reporting/calls.ts";
import type { AppServerClient } from "./app-server-client.ts";
import type { ChildAgents } from "./child-agents.ts";
import { childResult, childResultTool } from "./child-result.ts";
import { nativeItemKey } from "./native-history.ts";
import type { CodexRuntimeOptions } from "./provider.ts";
import type { ExecutionState } from "./task-server.ts";

/** Routes requests through the owning task and reserves panel reporting for its root turn. */
export function routeRequests(
  client: AppServerClient,
  ctx: RunContext,
  state: ExecutionState,
  children: ChildAgents,
  identified: Promise<string>,
  reporting: ReturnType<typeof nativeReporting>,
  request: CodexRuntimeOptions["request"],
) {
  client.onRequest = async (method, params, id, signal) => {
    const { threadId, turnId } = params;

    if (!state.threadId || typeof threadId !== "string") {
      throw new Error("Unexpected thread request.");
    }

    if (method === "mcpServer/elicitation/request" && !turnId) {
      return { action: "decline", content: null };
    }

    const rootTurn = await Promise.race([
      identified,
      client.disconnected.then(() => undefined),
    ]);

    if (!rootTurn || typeof turnId !== "string") {
      throw new Error("Unexpected turn request.");
    }

    const root = state.threadId === threadId;
    const origin = root ? undefined : await children.admit(threadId, turnId);

    if (root ? turnId !== rootTurn : !origin) {
      throw new Error("Unexpected turn request.");
    }

    if (signal.aborted) throw new Error("Request expired.");

    if (method === "item/tool/call") {
      if (origin) {
        return {
          success: false,
          contentItems: [
            {
              type: "inputText",
              text: "Only the root agent can use panel reporting tools.",
            },
          ],
        };
      }

      if (isChildLookup(params, state)) {
        return childResult(
          client,
          ctx.task,
          state.policy.home,
          params.arguments,
        );
      }

      return reporting.call(params);
    }

    const effective = state.policy.effective;
    if (!request || !effective) throw new Error("Unsupported native request.");

    const source: RunContext = origin
      ? {
          ...ctx,
          input: (tool, input, ...rest) =>
            ctx.input(tool, { ...input, agent_origin: origin }, ...rest),
        }
      : ctx;

    return request(
      source,
      method,
      params,
      id,
      signal,
      effective.mode,
      state.patches?.[nativeItemKey(threadId, turnId, params.itemId)],
    );
  };
}

function isChildLookup(params: Record<string, unknown>, state: ExecutionState) {
  return (
    params.tool === childResultTool.name &&
    params.namespace == null &&
    state.policy.effective?.subagents
  );
}
