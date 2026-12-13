// Opens the dev host's panel for scripted screenshots and MP4 recordings. See
// docs/ui-verification.md#screenshots and #recordings.

import type { FrameLocator, Locator, Page } from "@playwright/test";

import { HOST_SETTINGS_KEY } from "../host/host-helpers.ts";
import { CLAUDE_CODE } from "../presets.ts";
import {
  cropWithinViewport,
  rectangleBounds,
  watchBounds,
} from "./capture-bounds.ts";
import { devServer, withBrowser } from "./capture-browser.ts";
import { withCleanup, withTempDir } from "./capture-cleanup.ts";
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
import {
  screenshotPanel,
  scrollToCenter,
  toPagePixels,
  type ScreenshotOptions,
} from "./panel-screenshot.ts";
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
  /** Scrolls an element into view, then clicks its center with `page.mouse`. */
  click: (element: Locator) => Promise<void>;
  /** Scrolls an element into view, then moves `page.mouse` to its center. */
  hover: (element: Locator) => Promise<void>;
  /**
   * Waits for the panel's running animations and transitions to end. Skips
   * those that never end, such as loops and scroll-driven animations.
   */
  waitForAnimations: () => Promise<void>;
  /** Saves the panel, or a padded target in it, as a PNG. */
  screenshot: (out: string, options?: ScreenshotOptions) => Promise<void>;
  record: (
    out: string,
    actions: () => Promise<unknown>,
    options?: RecordingOptions,
  ) => Promise<void>;
};

/** Stops waiting after `timeoutMs`, such as while a fixture streams. */
export function waitForPanelAnimations(root: Locator, timeoutMs?: number) {
  // Page arguments drop `undefined`, so `null` means no limit.
  return root.evaluate(async (element, timeoutMs) => {
    const scope = element.shadowRoot ?? document;

    const deadline =
      timeoutMs === null ? undefined : performance.now() + timeoutMs;

    let ending: Animation[];

    do {
      // Transitions start a frame or two after the change that causes them,
      // such as Base UI removing a panel's starting style.
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);

      ending = scope
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === "running" &&
            animation.timeline instanceof DocumentTimeline &&
            animation.effect?.getComputedTiming().endTime !== Infinity,
        );

      // A removed element cancels its animations, which rejects `finished`.
      const finished = Promise.all(
        ending.map((animation) => animation.finished.catch(() => {})),
      );

      await (deadline === undefined
        ? finished
        : Promise.race([
            finished,
            new Promise((resolve) =>
              setTimeout(resolve, deadline - performance.now()),
            ),
          ]));
    } while (
      ending.length > 0 &&
      (deadline === undefined || performance.now() < deadline)
    );
  }, timeoutMs ?? null);
}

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

  await withTempDir("panel-video-", async (frames) => {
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
  });
}

/** Leave time to see the initial and final states on every recording. */
export async function playActions(
  page: Page,
  duration: number,
  actions: (() => Promise<unknown>) | undefined,
  start?: () => Promise<void>,
) {
  await page.waitForTimeout(500);
  await start?.();
  await Promise.all([actions?.(), page.waitForTimeout(duration)]);
  await page.waitForTimeout(800);
}

/** The desktop shell loads before its CLI session draws the first pane. */
export async function waitForPanel(page: Page, panel: FrameLocator) {
  const params = new URL(page.url()).searchParams;

  if (params.get("surface") !== CLAUDE_CODE) {
    await panel.locator("body *").first().waitFor();

    return;
  }

  await page.locator(".frame iframe").waitFor();

  await page
    .locator(".preview-status[role=status]")
    .waitFor({ state: "hidden" });

  const error = await page
    .locator(".preview-status[role=alert]")
    .allTextContents();

  if (error.length) throw new Error(error.join(", "));

  if (params.has("dw_task") && !params.has("dw_page")) {
    await panel.locator('[data-press-key="task-back"]').waitFor();
  } else {
    await panel.locator("[data-press-key]").first().waitFor();

    await panel
      .getByText("Loading tasks…", { exact: true })
      .waitFor({ state: "hidden" });
  }

  await panel
    .getByText("Loading messages…", { exact: true })
    .waitFor({ state: "hidden" });
}

/**
 * Opens a dev host path, such as `/?display=fullscreen&dw_task=<id>`. `host`
 * settings are saved in the host's storage before the page loads, and the
 * link's toolbar choices apply over them.
 */
export async function withPanel(
  path: string,
  script: (session: PanelSession) => Promise<unknown>,
  {
    host,
    root,
    ...setup
  }: PanelSetup & { host?: Record<string, unknown>; root?: string } = {},
) {
  const layout = panelLayout(setup);
  const server = await devServer("/", [], root);

  await withBrowser(server, async (browser) => {
    const page = await browser.newPage({
      viewport: layout.viewport,
      storageState: host && {
        cookies: [],
        origins: [
          {
            origin: server.origin,
            localStorage: [
              { name: HOST_SETTINGS_KEY, value: JSON.stringify(host) },
            ],
          },
        ],
      },
    });

    page.on("console", (message) => {
      if (message.type() === "error") {
        console.error(`Console error: ${message.text()}`);
      }
    });

    page.on("pageerror", (error) =>
      console.error(`Page error: ${error.message}`),
    );

    // Track fixture reads for screenshots and server shutdown.
    const reads = new Set<Promise<unknown>>();

    page.on("request", (request) => {
      if (request.url().startsWith(server.origin + "/fixture-service/")) {
        const read = request.response().finally(() => reads.delete(read));
        reads.add(read);
      }
    });

    const iframe = page.locator(".frame iframe");
    const panel = page.frameLocator(".frame iframe");

    const waitForAnimations = async () => {
      // A cold fixture service can return tab counts after the entry animation.
      if (!host?.slowAsyncReads) await Promise.allSettled(reads);
      await waitForPanelAnimations(panel.locator("body"));
    };

    await page.goto(`${server.origin}${path}`);
    await applyPanelLayout(page, layout);

    // Fixtures render with the first frame. Wait for fonts and entry
    // animations, but not for a fixture that keeps streaming.
    await waitForPanel(page, panel);

    await panel
      .locator("body")
      .evaluate(() => document.fonts.ready.then(() => undefined));

    await waitForPanelAnimations(panel.locator("body"), 1000);

    const center = async (element: Locator) => {
      const box = await iframe.boundingBox();
      if (!box) throw new Error("The panel iframe has no layout box");

      const rect = await element.evaluate((node) =>
        node.getBoundingClientRect().toJSON(),
      );

      const { left, top, right, bottom } = toPagePixels(
        box,
        rect,
        layout.scale,
      );

      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    };

    const pointAt = async (element: Locator) => {
      await scrollToCenter(element);

      return center(element);
    };

    await withCleanup(
      () =>
        script({
          page,
          panel,
          center,
          click: async (element) => {
            const { x, y } = await pointAt(element);
            await page.mouse.click(x, y);
          },
          hover: async (element) => {
            const { x, y } = await pointAt(element);
            await page.mouse.move(x, y);
          },
          waitForAnimations,
          screenshot: (out, options = {}) =>
            screenshotPanel(page, iframe, layout.scale, out, options),
          record: (out, actions, options = {}) =>
            recordPanel(page, iframe, out, actions, options),
        }),
      () => Promise.allSettled(reads),
    );
  });
}
