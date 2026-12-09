import { useRef } from "react";

import { useClampOverflow } from "../../../shared/components/clamped-text/use-clamp-overflow.ts";
import { TooltipWrapper } from "../../../shared/components/tooltip.tsx";

type ActivitySummaryProps = {
  className: string;
  text: string;
};

/**
 * An activity row's summary line, such as a tool's command. When the line
 * cuts the text off, hovering or focusing it shows the full text in a tooltip.
 */
export function ActivitySummary({ className, text }: ActivitySummaryProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const overflowing = useClampOverflow(ref, true, text);

  return (
    <TooltipWrapper
      label={text}
      content={<span className="activity-summary-tooltip">{text}</span>}
      triggerLabel={null}
      disabled={!overflowing}
    >
      {/* Focusable only when cut off, so the keyboard can open the tooltip. */}
      <p ref={ref} className={className} tabIndex={overflowing ? 0 : undefined}>
        {text}
      </p>
    </TooltipWrapper>
  );
}
