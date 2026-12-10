import { formatCount } from "../../../../../core/shared/text.ts";
import type { Task } from "../../../../app/state/types.ts";
import { ProgressRing } from "../../../../shared/components/progress-ring/progress-ring.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { contextUsage } from "./context-usage.ts";

type ContextUsageMeterProps = { task: Task };

/**
 * How full the task's context window was after its latest response, as the
 * second run setting. The ring shows alone, and its tooltip gives the
 * percentage.
 */
export function ContextUsageMeter({ task }: ContextUsageMeterProps) {
  const usage = contextUsage(task);
  if (!usage) return null;
  const { share, status, note, categories, warning } = usage;

  // The whole item, separator included, opens the tooltip.
  return (
    <TooltipWrapper
      label={`${status}. ${note}`}
      content={
        <>
          <span className="run-setting-tooltip-status">{status}</span>
          <span className="run-setting-tooltip-note">{note}</span>
          <span className="run-setting-tooltip-rows context-usage-tooltip-rows">
            {categories.map(({ name, tokens }) => (
              <span key={name}>
                <span>{name}</span>
                <span>{formatCount(tokens)}</span>
              </span>
            ))}
          </span>
        </>
      }
    >
      <li
        className="context-usage-meter run-setting-trigger"
        data-warning={warning ? "" : undefined}
        tabIndex={0}
      >
        <span className="run-setting-value">
          <ProgressRing value={share} />
        </span>
      </li>
    </TooltipWrapper>
  );
}
