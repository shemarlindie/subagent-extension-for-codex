// Records the dev host's panel as an MP4. See docs/ui-verification.md#recordings.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FrameLocator, Locator, Page } from "@playwright/test";

import {
  cropWithinViewport,
  rectangleBounds,
  watchBounds,
} from "./capture-bounds.ts";
import { devServer, withBrowser } from "./capture-browser.ts";
import { withCleanup } from "./capture-cleanup.ts";
import {
  applyPanelLayout,
  panelLayout,
  type PanelSetup,
} from "./panel-layout.ts";
import {
  encodePanelMp4,
  validateOutputCanvas,
  type CaptureRect,
  type OutputCanvas,
} from "./panel-mp4.ts";
import { capturePngFrames } from "./screencast.ts";

type RecordingOptions = {
  /** Defaults to the whole panel. Rectangles use top-level capture pixels. */
  target?: Locator | CaptureRect;
  /** Defaults to the size of the captured area. */
  output?: OutputCanvas;
};

type PanelSession = {
  page: Page;
  panel: FrameLocator;
  /**
   * An element's center for `page.mouse`. Playwright places elements in the
   * zoomed iframe as if unzoomed, so its own clicks and hovers miss.
   */
  center: (element: Locator) => Promise<{ x: number; y: number }>;
  /**
   * Waits for the panel's running animations and transitions to end. Skips
   * those that never end, such as loops and scroll-driven animations.
   */
  waitForAnimations: () => Promise<void>;
  record: (
    out: string,
    actions: () => Promise<unknown>,
    options?: RecordingOptions,
  ) => Promise<void>;
};

async function captureTarget(
  locator: Locator,
  followIframe: boolean,
  capture: () => Promise<string>,
) {
  const watcher = await watchBounds(locator, followIframe);

  return withCleanup(
    async () => {
      const result = await withCleanup(capture, () =>
        watcher.evaluate((watcher) => watcher.stop()),
      );

      const bounds = await watcher.evaluate((watcher) => watcher.bounds);

      return { result, bounds };
    },
    () => watcher.dispose(),
  );
}

async function recordPanel(
  page: Page,
  iframe: Locator,
  out: string,
  actions: () => Promise<unknown>,
  { target, output }: RecordingOptions,
) {
  if (output) validateOutputCanvas(output);

  const viewport = page.viewportSize();

  if (!viewport) {
    throw new Error("Set a browser viewport before recording an MP4");
  }

  const selected = target ?? iframe;
  const frames = await mkdtemp(join(tmpdir(), "panel-video-"));

  await withCleanup(
    async () => {
      const capture = () => capturePngFrames(page, frames, actions, viewport);
      let result: string;
      let crop: CaptureRect;

      if ("width" in selected) {
        crop = cropWithinViewport(rectangleBounds(selected), viewport);
        result = await capture();
      } else {
        const captured = await captureTarget(
          selected,
          target === undefined,
          capture,
        );

        result = captured.result;
        crop = cropWithinViewport(captured.bounds, viewport);
      }

      await encodePanelMp4(frames, out, crop, output);
      console.log(`${out} (${result})`);
    },
    () => rm(frames, { recursive: true, force: true }),
  );
}

/** Opens a dev host path, such as `/?display=fullscreen&dw_task=<id>`. */
export async function withPanel(
  path: string,
  script: (session: PanelSession) => Promise<unknown>,
  setup: PanelSetup = {},
) {
  const layout = panelLayout(setup);
  const server = await devServer("/");

  await withBrowser(server, async (browser) => {
    const page = await browser.newPage({ viewport: layout.viewport });

    const iframe = page.locator(".frame iframe");
    const panel = page.frameLocator(".frame iframe");
    await page.goto(`${server.origin}${path}`);
    await applyPanelLayout(page, layout);

    await panel.locator("body *").first().waitFor();
    await page.waitForTimeout(1000);

    await script({
      page,
      panel,
      center: async (element) => {
        const box = await iframe.boundingBox();
        if (!box) throw new Error("The panel iframe has no layout box");

        const rect = await element.evaluate((node) =>
          node.getBoundingClientRect().toJSON(),
        );

        return {
          x: box.x + (rect.x + rect.width / 2) * layout.scale,
          y: box.y + (rect.y + rect.height / 2) * layout.scale,
        };
      },
      waitForAnimations: () =>
        panel.locator("body").evaluate(async () => {
          let ending: Animation[];

          do {
            // Transitions start a frame or two after the change that causes
            // them, such as Base UI removing a panel's starting style.
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);

            ending = document
              .getAnimations()
              .filter(
                (animation) =>
                  animation.playState === "running" &&
                  animation.timeline instanceof DocumentTimeline &&
                  animation.effect?.getComputedTiming().endTime !== Infinity,
              );

            // A removed element cancels its animations, which rejects `finished`.
            await Promise.all(
              ending.map((animation) => animation.finished.catch(() => {})),
            );
          } while (ending.length > 0);
        }),
      record: (out, actions, options = {}) =>
        recordPanel(page, iframe, out, actions, options),
    });
  });
}
