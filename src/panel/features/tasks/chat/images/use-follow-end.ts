import { useEffect, useRef, type RefObject } from "react";

/** How close to the end still counts as there, in pixels. */
const NEAR_END = 24;

/**
 * Keeps a sideways scrolling row at its end as items arrive and grow, until
 * the reader scrolls back. Scrolling to the end resumes it.
 */
export function useFollowEnd(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  count: number,
) {
  const following = useRef(true);

  useEffect(() => {
    const row = ref.current;
    if (!row || !active) return;

    let last = row.scrollLeft;

    // An item can outgrow the scroll between frames, so being short of the end
    // only counts as the reader's choice when the row moved back.
    const scrolled = () => {
      const left = row.scrollWidth - row.clientWidth - row.scrollLeft;
      if (left < NEAR_END) following.current = true;
      else if (row.scrollLeft < last) following.current = false;
      last = row.scrollLeft;
    };

    const observer = new ResizeObserver(() => {
      if (following.current) row.scrollLeft = row.scrollWidth;
    });

    row.addEventListener("scroll", scrolled, { passive: true });
    for (const item of row.children) observer.observe(item);

    return () => {
      row.removeEventListener("scroll", scrolled);
      observer.disconnect();
    };
  }, [ref, active, count]);
}
