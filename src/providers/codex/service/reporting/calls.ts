import { createHash } from "node:crypto";

import { z } from "zod";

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
  const tools = reportingTools(ctx).filter(
    (tool) => tool.name !== "visual_guide",
  );

  const specs = tools.map((tool) => ({
    type: "function",
    name: "subx_" + tool.name,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.schema),
  }));

  return {
    specs,
    call(params: Record<string, unknown>) {
      const checkpoint = ctx.execution;
      const tool = tools.find((t) => "subx_" + t.name === params.tool);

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
        const result = tool.call(params.arguments);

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
