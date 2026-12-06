import { z } from "zod";

import {
  numberedPlan,
  reportingPrompt,
} from "../../../../core/service/features/providers/reporting/prompt.ts";
import { reportingTools } from "../../../../core/service/features/providers/reporting/worker-tools.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";

/** A text result for a native dynamic tool call. */
export function toolResponse(text: string, success = true) {
  return { success, contentItems: [{ type: "inputText" as const, text }] };
}

const toolName = (name: string) => "subx_" + name;

export const codexReportingPrompt =
  "When your panel reporting tools are available, follow these instructions.\n" +
  reportingPrompt(toolName) +
  `\nBefore showing a visual, use ${toolName("visual_guide")}. After context compaction, read the current panel plan with an empty ${toolName("update_plan")} call before continuing it.`;

export function nativeReporting(ctx: RunContext) {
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

      if (!tool || params.namespace != null) {
        throw new Error("Unknown reporting call.");
      }

      const { text, isError } =
        tool.name === "update_plan" &&
        z.strictObject({}).safeParse(params.arguments).success
          ? {
              text:
                numberedPlan(ctx.task.plan?.steps ?? []) || "No panel plan.",
              isError: false,
            }
          : tool.call(params.arguments);

      return toolResponse(text, !isError);
    },
  };
}
