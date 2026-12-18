import { useEffect, useEffectEvent, type RefObject } from "react";

/** Keeps one notch of a mouse wheel to a small step. */
const MAX_PINCH = 25;

/**
 * Moves an image larger than its scroll area in any direction, by dragging it
 * or scrolling with two fingers. `onPinch` receives how much a trackpad pinch
 * scales the image, and the pointer's position.
 */
export function useImageGestures(
  ref: RefObject<HTMLElement | null>,
  onPinch: (scale: number, x: number, y: number) => void,
) {
  const pinch = useEffectEvent(onPinch);

  useEffect(() => {
    const area = ref.current;
    if (!area) return;

    let grabbed: { x: number; y: number } | undefined;

    const wheel = (event: WheelEvent) => {
      const { clientX, clientY, ctrlKey, deltaX, deltaY } = event;
      event.preventDefault();

      // Browsers report a trackpad pinch as a wheel turned with Control held.
      if (ctrlKey) {
        const delta = Math.max(-MAX_PINCH, Math.min(deltaY, MAX_PINCH));
        pinch(Math.exp(-delta / 100), clientX, clientY);
      } else {
        // The browser can hold a mostly straight scroll to one direction.
        area.scrollBy(deltaX, deltaY);
      }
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
