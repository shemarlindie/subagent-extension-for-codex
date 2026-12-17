import { useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import {
  canAnimate,
  MOTION,
} from "../../../../shared/components/motion/motion-utils.ts";
import { useImageGestures } from "./use-image-gestures.ts";
import type { ImageRead } from "./use-viewed-image.ts";

/** The buttons' stops, as percentages of the size that fits the gallery. */
export const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];
const MIN_ZOOM = Math.min(...ZOOM_STEPS);
/** An image zooms at least this far, and further to reach its actual size. */
const MAX_ZOOM = Math.max(...ZOOM_STEPS);

export type Zoom = { percent: number; atLimit: boolean };
const FIT: Zoom = { percent: 100, atLimit: false };

/**
 * Zooms the image in `stage` by pinching, or to a percentage with `zoomTo`.
 * Each image starts at the size that fits.
 */
export function useImageZoom(
  stage: RefObject<HTMLElement | null>,
  read: ImageRead | undefined,
) {
  const [zoomed, setZoomed] = useState<Zoom & { read: ImageRead }>();
  const zoom: Zoom = zoomed && zoomed.read === read ? zoomed : FIT;

  useImageGestures(stage, (scale, x, y) =>
    zoomAround(zoom.percent * scale, x, y),
  );

  /** Keeps the given point of the image in place. */
  function zoomAround(percent: number, x: number, y: number, eased = false) {
    const area = stage.current;
    const image = area?.querySelector("img");
    if (!area || !image || !read) return;

    const from = image.getBoundingClientRect();
    for (const animation of image.getAnimations()) animation.cancel();

    const actual = (zoom.percent * image.naturalWidth) / image.offsetWidth;
    const max = Math.max(MAX_ZOOM, actual);
    const next = Math.min(Math.max(percent, MIN_ZOOM), max);

    flushSync(() => setZoomed({ read, percent: next, atLimit: next === max }));

    const resized = image.getBoundingClientRect();
    const scale = resized.width / from.width;

    area.scrollBy(
      resized.x + (x - from.x) * scale - x,
      resized.y + (y - from.y) * scale - y,
    );

    if (!eased || !canAnimate(image)) return;
    const to = image.getBoundingClientRect();

    image.animate(
      {
        transformOrigin: ["0 0", "0 0"],
        transform: [
          `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${1 / scale})`,
          "none",
        ],
      },
      { duration: MOTION.base, easing: MOTION.easing },
    );
  }

  /** Eases to a percentage around the middle of the visible part. */
  function zoomTo(percent: number) {
    const area = stage.current?.getBoundingClientRect();
    if (!area) return;
    const { x, y, width, height } = area;
    zoomAround(percent, x + width / 2, y + height / 2, true);
  }

  return { zoom, zoomTo };
}
