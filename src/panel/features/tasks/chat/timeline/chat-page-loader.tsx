import { useEffect, useRef, type RefObject } from "react";

import { useController } from "../../../../app/state/controller-context.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { scrollContainer } from "../../../../shared/utils/scroll-container.ts";

type ChatPageLoaderProps = {
  /** `older` sits above the items and `newer` below them. */
  edge: "older" | "newer";
  viewportRef: RefObject<HTMLDivElement | null>;
  /** The item shown at this edge. Each new one checks again whether more should load. */
  edgeItem?: string;
};

/**
 * The row at an edge of Chat while more remains past it, which loads the next
 * page once it comes within a screen of view. It holds no reading position,
 * so the rows a page adds leave the reader where they were.
 */
export function ChatPageLoader({
  edge,
  viewportRef,
  edgeItem,
}: ChatPageLoaderProps) {
  const controller = useController();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    const viewport = viewportRef.current;

    if (!row || !viewport) return;

    // Observing reports the row's place at once, so a page too short to move
    // it out of reach loads the next.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;

        controller.run(() =>
          edge === "older"
            ? controller.taskDetails.loadOlderChat()
            : controller.taskDetails.loadNewerChat(),
        );
      },
      {
        root: scrollContainer(viewport),
        rootMargin: edge === "older" ? "100% 0px 0px 0px" : "0px 0px 100% 0px",
      },
    );

    observer.observe(row);

    return () => observer.disconnect();
  }, [controller, viewportRef, edge, edgeItem]);

  return (
    <div ref={ref} className="chat-page-loader">
      <LoadingSpinner />
      <span>
        {edge === "older"
          ? "Loading earlier messages…"
          : "Loading newer messages…"}
      </span>
    </div>
  );
}
