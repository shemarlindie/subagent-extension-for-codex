import * as z from "zod";

const count = z.number().int().nonnegative();

export const tokenCounts = z.object({
  totalTokens: count,
  inputTokens: count,
  cachedInputTokens: count,
  cacheWriteInputTokens: count,
  outputTokens: count,
  reasoningOutputTokens: count,
});

export const sessionTokens = z.object({
  thread_id: z.string(),
  through_turn: z.number().int().optional(),
  total: tokenCounts,
});
