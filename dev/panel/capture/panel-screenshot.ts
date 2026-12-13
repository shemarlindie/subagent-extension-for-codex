// Saves a PNG of the dev host's panel. See docs/ui-verification.md#screenshots.
import type { Locator, Page } from "@playwright/test";

import { cropWithinViewport } from "./capture-bounds.ts";

export type ScreenshotOptions = {
  /** An element in the panel. Defaults to the whole panel. */
  target?: Locator;
  /** Space around the target in panel CSS pixels. */
  pad?: number;
};

type Rect = { left: number; top: number; right: number; bottom: number };

const FIT_ATTEMPTS = 3;

const CENTER: ScrollIntoViewOptions = {
  block: "center",
  inline: "center",
  behavior: "instant",
};

function viewportSize(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Set a browser viewport before a screenshot");

  return viewport;
}

/**
 * Maps a rectangle inside the zoomed panel to `page` pixels. Chromium reports
 * local CSS coordinates inside the iframe.
 */
export function toPagePixels(
  iframe: { x: number; y: number },
  rect: Rect,
  scale: number,
): Rect {
  return {
    left: iframe.x + rect.left * scale,
    top: iframe.y + rect.top * scale,
    right: iframe.x + rect.right * scale,
    bottom: iframe.y + rect.bottom * scale,
  };
}

/** Scrolls an element to the middle of its scroll containers, clear of sticky headers. */
export function scrollToCenter(element: Locator) {
  return element.evaluate(
    (node, center) => node.scrollIntoView(center),
    CENTER,
  );
}

// Scrolls the target into view and checks that it fits in the panel, with
// nothing such as a sticky header covering its edges.
function fitTarget(target: Locator) {
  return target.evaluate(async (node, center) => {
    // Sticky layouts measure a frame after a resize.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);

    if (!node.isConnected) return null;
    node.scrollIntoView(center);

    const { left, top, right, bottom } = node.getBoundingClientRect();
    const x = Math.min(Math.max((left + right) / 2, 0), innerWidth - 1);

    const visible =
      top >= 0 &&
      bottom <= innerHeight &&
      [top + 1, bottom - 1].every((y) => {
        const hit = (
          node.getRootNode() as Document | ShadowRoot
        ).elementFromPoint(x, y);

        return hit !== null && node.contains(hit);
      });

    return { rect: { left, top, right, bottom }, visible };
  }, CENTER);
}

/**
 * Saves the panel or a padded `target` as a PNG. Grows the viewport height
 * until the target fits uncovered, and trims padding to the panel.
 */
export async function screenshotPanel(
  page: Page,
  iframe: Locator | undefined,
  scale: number,
  out: string,
  { target, pad = 0 }: ScreenshotOptions,
) {
  if (!Number.isFinite(pad) || pad < 0) {
    throw new Error("Screenshot padding must be zero or a positive number");
  }

  let rect: Rect | undefined;

  for (let attempt = 1; target && !rect; attempt++) {
    const fit = await fitTarget(target);

    if (!fit) {
      if (attempt === FIT_ATTEMPTS) {
        throw new Error("The target kept moving during capture.");
      }

      continue;
    }

    if (fit.visible) {
      rect = fit.rect;
    } else if (!iframe) {
      throw new Error("The target is cut off or covered. Use a larger --size.");
    } else if (attempt === FIT_ATTEMPTS) {
      throw new Error(
        "The screenshot target is still cut off or covered after growing the viewport",
      );
    } else {
      const viewport = viewportSize(page);
      const height = fit.rect.bottom - fit.rect.top + 2 * pad;

      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height + Math.ceil(height * scale),
      });
    }
  }

  const box = iframe
    ? await iframe.boundingBox()
    : { x: 0, y: 0, ...viewportSize(page) };

  if (!box) throw new Error("The panel iframe has no layout box");

  const frame = {
    left: box.x,
    top: box.y,
    right: box.x + box.width,
    bottom: box.y + box.height,
  };

  const area = rect
    ? toPagePixels(
        box,
        {
          left: rect.left - pad,
          top: rect.top - pad,
          right: rect.right + pad,
          bottom: rect.bottom + pad,
        },
        scale,
      )
    : frame;

  const clip =
    iframe || rect
      ? cropWithinViewport(
          {
            left: Math.max(area.left, frame.left),
            top: Math.max(area.top, frame.top),
            right: Math.min(area.right, frame.right),
            bottom: Math.min(area.bottom, frame.bottom),
          },
          viewportSize(page),
        )
      : undefined;

  await page.screenshot({
    path: out,
    clip,
    // Desktop redraws can restart transitions and restore the caret mid-capture.
    style:
      "* { transition: none !important; caret-color: transparent !important; }",
  });

  console.log(out);
}
