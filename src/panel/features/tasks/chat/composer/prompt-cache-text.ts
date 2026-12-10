import type { PromptCacheLeft } from "../../../../../core/shared/providers/prompt-cache.ts";

const MINUTE_MS = 60_000;
/** Time left when the warning color starts, by cache lifetime. */
const WARNING_MS = { "5m": 2 * MINUTE_MS, "1h": 10 * MINUTE_MS };

/** Whole minutes rounded down, `2m`, or `<1m` in the last minute. */
export function cacheTimeLeft(ms: number) {
  return ms < MINUTE_MS ? "<1m" : `${Math.floor(ms / MINUTE_MS)}m`;
}

/** `Prompt cache warm for about 2 more mins`, or `expires soon` in the last minute. */
function warmStatus(ms: number) {
  const minutes = Math.floor(ms / MINUTE_MS);
  if (minutes === 0) return "Prompt cache expires soon";

  return `Prompt cache warm for about ${minutes} more min${minutes === 1 ? "" : "s"}`;
}

/** The tooltip's status line and the note that explains it. */
export function promptCacheText(left: PromptCacheLeft) {
  switch (left.state) {
    case "warm":
      return {
        status: warmStatus(left.ms),
        note: "Your next reply reuses the cache.",
      };
    case "expired":
      return {
        status: "Prompt cache probably expired",
        note: "Your next reply rebuilds the cache.",
      };
  }
}

export const PROMPT_CACHE_HELP =
  "Replies that use the cache consume less plan usage.";

/** Whether the cache is close to expiring. */
export const promptCacheWarning = (left: PromptCacheLeft) =>
  left.state === "warm" && left.ms < WARNING_MS[left.ttl];
