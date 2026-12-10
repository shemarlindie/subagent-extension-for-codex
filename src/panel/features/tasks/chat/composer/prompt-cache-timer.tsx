import {
  promptCacheEnd,
  promptCacheLeft,
} from "../../../../../core/shared/providers/prompt-cache.ts";
import type { Task } from "../../../../app/state/types.ts";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { useNow } from "../../../../shared/utils/use-now.ts";
import {
  cacheTimeLeft,
  PROMPT_CACHE_HELP,
  promptCacheText,
  promptCacheWarning,
} from "./prompt-cache-text.ts";

type PromptCacheTimerProps = { task: Task };

const STATE_ICONS = { warm: "timer", expired: "timer-off" } as const;

/**
 * Roughly how long the task's prompt cache stays warm, as the first run
 * setting. A follow-up sent in time reuses the cached conversation.
 */
export function PromptCacheTimer({ task }: PromptCacheTimerProps) {
  const end = promptCacheEnd(task);
  const now = useNow(end !== undefined, end);
  const left = promptCacheLeft(task, now);

  if (!left) return null;

  const { status, note } = promptCacheText(left);

  // The whole item opens the tooltip.
  return (
    <TooltipWrapper
      label={`${status}. ${note} ${PROMPT_CACHE_HELP}`}
      content={
        <>
          <span className="run-setting-tooltip-status">{status}</span>
          <span className="run-setting-tooltip-note">{note}</span>
          <span className="prompt-cache-tooltip-help">
            <Icon name="info" size={8} />
            {PROMPT_CACHE_HELP}
          </span>
        </>
      }
    >
      <li
        className="prompt-cache-timer run-setting-trigger"
        data-warning={promptCacheWarning(left) ? "" : undefined}
        tabIndex={0}
      >
        <span className="run-setting-value">
          <Icon name={STATE_ICONS[left.state]} size={12} />
          {left.state !== "expired" && (
            <span aria-hidden="true">{cacheTimeLeft(left.ms)}</span>
          )}
        </span>
      </li>
    </TooltipWrapper>
  );
}
