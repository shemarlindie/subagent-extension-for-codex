import { useEffect, type RefObject } from "react";

/**
 * Moves an image larger than its scroll area in any direction, by dragging it
 * or scrolling with two fingers.
 */
export function useImagePan(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const area = ref.current;
    if (!area) return;

    let grabbed: { x: number; y: number } | undefined;

    // The browser can hold a mostly straight scroll to one direction.
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      area.scrollBy(event.deltaX, event.deltaY);
    };

    const grab = (event: PointerEvent) => {
      const { button, clientX, clientY, pointerId, target } = event;
      if (button !== 0 || !(target instanceof HTMLImageElement)) return;

      // Capture keeps the click that ends a drag on the image. Beside it, the
      // click would close the gallery.
      target.setPointerCapture(pointerId);
      grabbed = { x: area.scrollLeft + clientX, y: area.scrollTop + clientY };
    };

    const drag = ({ clientX, clientY }: PointerEvent) => {
      if (grabbed) area.scrollTo(grabbed.x - clientX, grabbed.y - clientY);
    };

    const release = () => {
      grabbed = undefined;
    };

    area.addEventListener("wheel", wheel, { passive: false });
    area.addEventListener("pointerdown", grab);
    area.addEventListener("pointermove", drag);
    area.addEventListener("lostpointercapture", release);

    return () => {
      area.removeEventListener("wheel", wheel);
      area.removeEventListener("pointerdown", grab);
      area.removeEventListener("pointermove", drag);
      area.removeEventListener("lostpointercapture", release);
    };
  }, [ref]);
}
