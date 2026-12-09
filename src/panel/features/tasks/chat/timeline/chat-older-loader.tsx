import { useEffect, useRef, type RefObject } from "react";

import { useController } from "../../../../app/state/controller-context.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { scrollContainer } from "../../../../shared/utils/scroll-container.ts";

type ChatOlderLoaderProps = {
  viewportRef: RefObject<HTMLDivElement | null>;
  /** The first item shown. Each new one checks again whether more should load. */
  first?: string;
};

/**
 * The top row while earlier Chat remains, which loads the next page once it
 * comes within a screen of view. It holds no reading position, so the rows a
 * page adds above the reader leave them where they were.
 */
export function ChatOlderLoader({ viewportRef, first }: ChatOlderLoaderProps) {
  const controller = useController();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    const viewport = viewportRef.current;

    if (!row || !viewport || typeof IntersectionObserver === "undefined") {
      return;
    }

    // Observing reports the row's place at once, so a page too short to move
    // it out of reach loads the next.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        controller.run(() => controller.taskDetails.loadOlderChat());
      },
      { root: scrollContainer(viewport), rootMargin: "100% 0px 0px 0px" },
    );

    observer.observe(row);

    return () => observer.disconnect();
  }, [controller, viewportRef, first]);

  return (
    <div ref={ref} className="chat-older">
      <LoadingSpinner />
      <span>Loading earlier messages…</span>
    </div>
  );
}
