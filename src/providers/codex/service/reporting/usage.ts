import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { sessionTokens, tokenCounts } from "../../shared/usage.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { updateTurn, type CodexContext } from "../runtime/turn-context.ts";

const notification = z.object({
  last: tokenCounts,
  total: tokenCounts,
  modelContextWindow: z.number().positive().nullish(),
});

const zero = {
  totalTokens: 0,
  inputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
};

export function baseline(
  task: Pick<
    RunContext["task"],
    "session_id" | "provider_options" | "provider" | "turn"
  >,
) {
  if (!task.session_id) return zero;

  const options = optionsForProvider(task.provider_options, task.provider);

  const previous = sessionTokens.safeParse(options.token_usage).data;

  return previous?.thread_id === task.session_id &&
    previous.through_turn === task.turn - 1
    ? previous.total
    : undefined;
}

export function recordUsage(
  ctx: CodexContext,
  state: ExecutionState,
  value: unknown,
  compacting?: { id: string; before: number; cumulative: number },
) {
  const data = notification.safeParse(value).data;
  if (!data || !state.threadId) return;
  const { last, total, modelContextWindow } = data;
  const thread_id = state.threadId;

  // Compaction updates the context size without advancing billed session usage.
  const compaction =
    compacting && total.totalTokens === compacting.cumulative
      ? {
          id: compacting.id,
          tokens: { before: compacting.before, after: last.totalTokens },
        }
      : state.compaction;

  updateTurn({ ctx, state }, { usage: total, compaction }, () => {
    ctx.sessionOption("token_usage", { thread_id, total });

    if (modelContextWindow) {
      const categories = [
        {
          name: "Uncached input",
          tokens:
            last.inputTokens -
            last.cachedInputTokens -
            last.cacheWriteInputTokens,
        },
        { name: "Cached input", tokens: last.cachedInputTokens },
        { name: "Cache writes", tokens: last.cacheWriteInputTokens },
        {
          name: "Output",
          tokens: last.outputTokens - last.reasoningOutputTokens,
        },
        { name: "Reasoning", tokens: last.reasoningOutputTokens },
      ].filter((row) => row.tokens > 0);

      ctx.sessionOption("context_usage", {
        total_tokens: last.totalTokens,
        window_tokens: modelContextWindow,
        auto_compact_tokens: null,
        categories,
      });
    } else {
      ctx.sessionOption("context_usage", undefined);
    }
  });

  return last.totalTokens;
}

export function turnUsage(state: Pick<ExecutionState, "baseline" | "usage">) {
  if (!state.baseline || !state.usage) return undefined;
  const before = state.baseline;
  const after = state.usage;
  const input = after.inputTokens - before.inputTokens;
  const cached = after.cachedInputTokens - before.cachedInputTokens;
  const writes = after.cacheWriteInputTokens - before.cacheWriteInputTokens;
  const output = after.outputTokens - before.outputTokens;

  if (Math.min(input - cached - writes, cached, writes, output) < 0) {
    return undefined;
  }

  return {
    input_tokens: input - cached - writes,
    cache_read_input_tokens: cached,
    cache_creation_input_tokens: writes,
    output_tokens: output,
  };
}
