import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import * as z from "zod";

import { claudeRateLimitLabels } from "./rate-limit-windows.ts";

type RateLimitMessage = Extract<SDKMessage, { type: "rate_limit_event" }>;

/** The native diagnostic frame retained by Claude-derived project events. */
export type ClaudeRawResponse = SDKMessage;

export type ClaudeRateLimitInfo = RateLimitMessage["rate_limit_info"];

export type ClaudeRateLimitWindowInfo = Pick<
  ClaudeRateLimitInfo,
  "status" | "rateLimitType" | "utilization" | "resetsAt"
>;

const rateLimitInfo = z.object({
  status: z.enum(["allowed", "allowed_warning", "rejected"]),
  rateLimitType: z
    .custom<keyof typeof claudeRateLimitLabels>(
      (value) =>
        typeof value === "string" &&
        Object.hasOwn(claudeRateLimitLabels, value),
    )
    .optional(),
  utilization: z.number().optional(),
  resetsAt: z.number().optional(),
});

/** Read only the SDK fields used to present a serialized rate-limit window. */
export function decodeClaudeRateLimitWindowInfo(
  value: unknown,
): ClaudeRateLimitWindowInfo | undefined {
  return rateLimitInfo.safeParse(value).data;
}
