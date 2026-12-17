import { useEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import {
  canAnimate,
  MOTION,
} from "../../../../shared/components/motion/motion-utils.ts";
import type { Size } from "../visual/visual-image.ts";
import { useImageGestures } from "./use-image-gestures.ts";
import type { ImageRead } from "./use-viewed-image.ts";

/** Percentages of an image's actual size. */
const STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];
const MAX_ZOOM = Math.max(...STEPS);

export type ImageZoom = {
  /** The zoom as a percentage of the image's actual size. */
  percent: number;
  /** The percentage that fits the gallery, at most 100. */
  fit: number;
  /** The next stops for the buttons, if any. */
  smaller?: number;
  larger?: number;
};

/**
 * Zooms the image in `stage` by pinching, or to a percentage with `zoomTo`.
 * Each image starts at the size that fits, and `width` is set once it zooms.
 */
export function useImageZoom(
  stage: RefObject<HTMLElement | null>,
  read: ImageRead | undefined,
) {
  const [room, setRoom] = useState<Size>();
  const [zoomed, setZoomed] = useState<{ read: ImageRead; percent: number }>();
  const size = read?.loaded?.size;

  const fit =
    size && room
      ? 100 * Math.min(1, room.width / size.width, room.height / size.height)
      : 100;

  const chosen = zoomed?.read === read ? zoomed?.percent : undefined;
  const percent = chosen ?? fit;
  // Without an image, there is nowhere to zoom.
  const stops = size ? [...STEPS, fit].sort((a, b) => a - b) : [];

  // Skips a stop that would show the same percentage.
  const zoom: ImageZoom = {
    percent,
    fit,
    smaller: stops.findLast((stop) => stop < percent - 0.5),
    larger: stops.find((stop) => stop > percent + 0.5),
  };

  useEffect(() => {
    if (!stage.current) return;

    const observer = new ResizeObserver(([entry]) =>
      setRoom(entry?.contentRect),
    );

    observer.observe(stage.current);

    return () => observer.disconnect();
  }, [stage]);

  useImageGestures(stage, (scale, x, y) => zoomAround(percent * scale, x, y));

  /** Keeps the given point of the image in place. */
  function zoomAround(target: number, x: number, y: number, eased = false) {
    const area = stage.current;
    const image = area?.querySelector("img");
    if (!area || !image || !read) return;

    const from = image.getBoundingClientRect();
    for (const animation of image.getAnimations()) animation.cancel();
    const next = Math.min(Math.max(target, stops[0] ?? fit), MAX_ZOOM);

    flushSync(() =>
      setZoomed(next === fit ? undefined : { read, percent: next }),
    );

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
  function zoomTo(target: number) {
    const area = stage.current?.getBoundingClientRect();
    if (!area) return;
    const { x, y, width, height } = area;
    zoomAround(target, x + width / 2, y + height / 2, true);
  }

  return {
    zoom,
    width: size && chosen && (size.width * chosen) / 100,
    zoomTo,
  };
}
