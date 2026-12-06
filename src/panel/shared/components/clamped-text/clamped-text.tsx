import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "../button/button.tsx";
import { canAnimate } from "../motion/motion-utils.ts";
import { useAnimatedHeight } from "../motion/use-animated-height.ts";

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
  const [overflowing, setOverflowing] = useState(false);
  useAnimatedHeight(ref, open);

  // Measure only the settled clamp. Mid-animation sizes would briefly hide
  // the button as it closes the text, and take its focus.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || open) return;

    const measure = () => {
      if (canAnimate(element) && element.getAnimations().length > 0) return;
      setOverflowing(element.scrollHeight > element.clientHeight + 1);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [children, open]);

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
