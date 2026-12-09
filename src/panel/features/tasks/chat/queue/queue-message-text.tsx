import { useRef, type ReactNode } from "react";

import { useClampOverflow } from "../../../../shared/components/clamped-text/use-clamp-overflow.ts";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";

type QueueMessageTextProps = {
  /** The whole message, which the tooltip shows. */
  text: string;
  /** What the row shows, `text` by default. */
  children?: ReactNode;
  className?: string;
};

/**
 * A queued or steer message, clamped to a few lines. Hovering or focusing a
 * clamped message shows all of it in a tooltip, outside the queue's height
 * limit.
 */
export function QueueMessageText({
  text,
  children = text,
  className,
}: QueueMessageTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const overflowing = useClampOverflow(ref, true, children);

  return (
    <TooltipWrapper
      label={text}
      content={<span className="chat-queue-tooltip">{text}</span>}
      triggerLabel={null}
      disabled={!overflowing}
    >
      {/* Focusable only when clamped, so the keyboard can open the tooltip. */}
      <p
        ref={ref}
        className={["chat-queue-text", className].filter(Boolean).join(" ")}
        tabIndex={overflowing ? 0 : undefined}
      >
        {children}
      </p>
    </TooltipWrapper>
  );
}
