import { useRef, useState } from "react";

import { TooltipWrapper } from "../../../shared/components/tooltip.tsx";

type ActivitySummaryProps = {
  className: string;
  text: string;
};

/**
 * An activity row's summary line, such as a tool's command. When the line
 * cuts the text off, hovering it shows the full text in a tooltip.
 */
export function ActivitySummary({ className, text }: ActivitySummaryProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);

  // Measure on open, so rows that fit or wrap never show a tooltip.
  const handleOpenChange = (next: boolean) => {
    const line = ref.current;
    setOpen(next && !!line && line.scrollWidth > line.clientWidth);
  };

  return (
    <TooltipWrapper
      label={text}
      content={<span className="activity-summary-tooltip">{text}</span>}
      open={open}
      onOpenChange={handleOpenChange}
    >
      <p ref={ref} className={className}>
        {text}
      </p>
    </TooltipWrapper>
  );
}
