import { createHash } from "node:crypto";

import { z } from "zod";

import {
  numberedPlan,
  reportingPrompt,
} from "../../../../core/service/features/providers/reporting/prompt.ts";
import { reportingTools } from "../../../../core/service/features/providers/reporting/worker-tools.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { updateTurn, type CodexContext } from "../runtime/turn-context.ts";

const response = z.object({
  success: z.boolean(),
  contentItems: z.array(
    z.object({ type: z.literal("inputText"), text: z.string() }),
  ),
});

export const reportingReceipt = z.object({ fingerprint: z.string(), response });

/** A text result for a native dynamic tool call. */
export function toolResponse(text: string, success = true) {
  return { success, contentItems: [{ type: "inputText" as const, text }] };
}

const toolName = (name: string) => "subx_" + name;

export const codexReportingPrompt =
  "When your panel reporting tools are available, follow these instructions.\n" +
  reportingPrompt(toolName) +
  `\nBefore showing a visual, use ${toolName("visual_guide")}. After context compaction, read the current panel plan with an empty ${toolName("update_plan")} call before continuing it.`;

function sortedFields(_key: string, value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const fields = value as Record<string, unknown>;

  return Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key]]),
  );
}

export function nativeReporting(ctx: CodexContext, state: ExecutionState) {
  const tools = reportingTools(ctx);

  const specs = tools.map((tool) => ({
    type: "function",
    name: toolName(tool.name),
    description:
      tool.name === "update_plan"
        ? tool.description +
          "\nCall with no arguments to read the current panel plan."
        : tool.description,
    inputSchema: z.toJSONSchema(tool.schema),
  }));

  return {
    specs,
    call(params: Record<string, unknown>) {
      const tool = tools.find((t) => toolName(t.name) === params.tool);

      if (
        !tool ||
        params.namespace != null ||
        typeof params.callId !== "string"
      ) {
        throw new Error("Unknown reporting call.");
      }

      // An app-server reissues a pending call with its original call ID after reconnect.
      const key = JSON.stringify(params.callId);

      const fingerprint = createHash("sha256")
        .update(JSON.stringify([params.tool, params.arguments], sortedFields))
        .digest("hex");

      const existing = state.reports?.[key];

      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          throw new Error("Reporting call changed on replay.");
        }

        return existing.response;
      }

      const reports = { ...state.reports };

      updateTurn({ ctx, state }, { reports }, () => {
        const { text, isError } =
          tool.name === "update_plan" &&
          z.strictObject({}).safeParse(params.arguments).success
            ? {
                text:
                  numberedPlan(ctx.task.plan?.steps ?? []) || "No panel plan.",
                isError: false,
              }
            : tool.call(params.arguments);

        reports[key] = {
          fingerprint,
          response: toolResponse(text, !isError),
        };
      });

      return reports[key]?.response;
    },
  };
}
