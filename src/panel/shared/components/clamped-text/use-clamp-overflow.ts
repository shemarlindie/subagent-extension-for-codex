import { useLayoutEffect, useState, type RefObject } from "react";

import { canAnimate } from "../motion/motion-utils.ts";

function clippedHorizontally(element: HTMLElement) {
  return element.scrollWidth > element.clientWidth + 1;
}

/**
 * Whether CSS cuts off some of `ref`'s text, with a line clamp or on one
 * `nowrap` line. Measures while `active`, and again when `content` or the
 * element's size changes.
 */
export function useClampOverflow(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  content: unknown,
) {
  const [overflowing, setOverflowing] = useState(false);

  // Measure only the settled clamp. Mid-animation sizes would briefly report
  // the wrong answer.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !active) return;

    const measure = () => {
      if (canAnimate(element) && element.getAnimations().length > 0) return;

      // A single line cuts text off at its end, and a line clamp at its
      // bottom. A long word in clamped text may overflow sideways, which a
      // tooltip or Show more wouldn't fix.
      const oneLine = getComputedStyle(element).whiteSpace === "nowrap";

      setOverflowing(
        oneLine
          ? clippedHorizontally(element) ||
              // MiddleEllipsis clips each half inside the line.
              Array.from(
                element.querySelectorAll<HTMLElement>(
                  ".middle-ellipsis > span, .middle-ellipsis.text-ellipsis",
                ),
              ).some(clippedHorizontally)
          : element.scrollHeight > element.clientHeight + 1,
      );
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [ref, active, content]);

  return overflowing;
}
