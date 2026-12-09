import { useRef, useState, type ReactNode } from "react";

import { Button } from "../button/button.tsx";
import { useAnimatedHeight } from "../motion/use-animated-height.ts";
import { useClampOverflow } from "./use-clamp-overflow.ts";

type ClampedTextProps = {
  /** Styles the text. Clamp it in CSS while it has no `data-open` attribute. */
  className: string;
  children: ReactNode;
};

/**
 * Text that CSS clamps until the reader opens it. Shows **Show more** only
 * when the clamp hides something, and eases the height change.
 */
export function ClampedText({ className, children }: ClampedTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  useAnimatedHeight(ref, open);

  // Measured only while closed, so opening keeps the button and its focus.
  const overflowing = useClampOverflow(ref, !open, children);

  return (
    <>
      <p ref={ref} className={className} data-open={open || undefined}>
        {children}
      </p>
      {overflowing && (
        <Button
          variant="ghost"
          className="clamped-text-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show more"}
        </Button>
      )}
    </>
  );
}
