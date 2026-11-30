import { createHash } from "node:crypto";

import { z } from "zod";

import {
  numberedPlan,
  reportingPrompt,
} from "../../../../core/service/features/providers/reporting/prompt.ts";
import { reportingTools } from "../../../../core/service/features/providers/reporting/worker-tools.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { ExecutionState } from "../runtime/task-server.ts";

const response = z.object({
  success: z.boolean(),
  contentItems: z.array(
    z.object({ type: z.literal("inputText"), text: z.string() }),
  ),
});

export const reportingReceipt = z.object({ fingerprint: z.string(), response });

const toolName = (name: string) => "subx_" + name;

export const codexReportingPrompt =
  "When your panel reporting tools are available, follow these instructions.\n" +
  reportingPrompt(toolName) +
  `\nBefore showing a visual, use ${toolName("visual_guide")}. After context compaction, read the current panel plan with an empty ${toolName("update_plan")} call before continuing it.`;

function isEmptyObject(value: unknown) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  );
}

function sortedFields(_key: string, value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const fields = value as Record<string, unknown>;

  return Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key]]),
  );
}

export function nativeReporting(ctx: RunContext, state: ExecutionState) {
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
      const checkpoint = ctx.execution;
      const tool = tools.find((t) => toolName(t.name) === params.tool);

      if (
        !tool ||
        !checkpoint ||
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
      const next = { ...state, reports };

      checkpoint.save(next, () => {
        const result =
          tool.name === "update_plan" && isEmptyObject(params.arguments)
            ? {
                content: [
                  {
                    text:
                      numberedPlan(ctx.task.plan?.steps ?? []) ||
                      "No panel plan.",
                  },
                ],
                isError: false,
              }
            : tool.call(params.arguments);

        reports[key] = {
          fingerprint,
          response: {
            success: !result.isError,
            contentItems: result.content.map(({ text }) => ({
              type: "inputText",
              text,
            })),
          },
        };
      });

      state.reports = reports;

      return reports[key]?.response;
    },
  };
}
