import { optionsForProvider } from "../../../../../core/shared/providers/options.ts";
import { contextUsageSchema } from "../../../../../core/shared/providers/session-reports.ts";
import { formatCount } from "../../../../../core/shared/text.ts";
import type { Task } from "../../../../app/state/types.ts";

/** Share of the window where the warning color starts. */
const WARNING_SHARE = 0.8;

/** How full the window is, as a whole percentage. */
const percent = (tokens: number, window: number) =>
  Math.round((tokens / window) * 100);

/** How full the task's context window was after its latest response, in words. */
export function contextUsage(task: Task) {
  const usage = contextUsageSchema.safeParse(
    optionsForProvider(task.provider_options, task.provider).context_usage,
  ).data;

  if (!usage) return undefined;

  const share = usage.total_tokens / usage.window_tokens;
  const used = percent(usage.total_tokens, usage.window_tokens);
  let note = `${formatCount(usage.total_tokens)} of ${formatCount(usage.window_tokens)} tokens used.`;

  if (usage.auto_compact_tokens === undefined) {
    note += " Auto-compact is off.";
  } else if (usage.auto_compact_tokens !== null) {
    note += ` Auto-compacts at ${percent(usage.auto_compact_tokens, usage.window_tokens)}%.`;
  }

  return {
    share,
    used,
    warning: share >= WARNING_SHARE,
    status: `Context window ${used}% full`,
    note,
    categories: usage.categories.toSorted((a, b) => b.tokens - a.tokens),
  };
}
