import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

import { extractFile, listPackage } from "@electron/asar";
import type { Page } from "@playwright/test";

import type { Size } from "../../panel/capture/panel-layout.ts";
import { screenshotPanel } from "../../panel/capture/panel-screenshot.ts";
import { waitForPanelAnimations } from "../../panel/capture/panel-video.ts";
import type { Driver } from "../../panel/capture/steps.ts";

const archive =
  process.env.CLAUDE_DESKTOP_ASAR ||
  "/Applications/Claude.app/Contents/Resources/ion-dist.asar";

const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

/** Replay a fixture drawing through the installed desktop renderer, offline. */
export async function desktop(
  page: Page,
  draw: (size: Size) => Promise<object>,
  theme: string,
  discard: boolean,
  interactive: boolean,
) {
  if (!existsSync(archive)) {
    throw new Error(
      "Set CLAUDE_DESKTOP_ASAR to Claude Desktop's ion-dist.asar or use --tree.",
    );
  }

  const files = listPackage(archive, { isPack: false });

  const asset = (name: string, extension = ".js") => {
    const path = files.find(
      (file) =>
        file.startsWith("/assets/v1/" + name + "-") && file.endsWith(extension),
    );

    if (!path) {
      throw new Error(`Unsupported Claude Desktop renderer: missing ${name}`);
    }

    return path;
  };

  const modules = {
    frame: asset("vendor-frame"),
    vendor: asset("vendor-all-0"),
    pane: asset("c2719cf1b"),
  };

  const css = [
    "c19e90103",
    "c2800af3e",
    "c6a992d55",
    "shared-frame",
    "shared-styles",
  ].map((name) => asset(name, ".css"));

  const html = await readFile(
    new URL("./desktop.html", import.meta.url),
    "utf8",
  );

  const origin = "https://mod.invalid";

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();

    if (url.pathname === "/") {
      return route.fulfill({
        contentType: "text/html",
        body: html.replace(
          "<!-- assets -->",
          () =>
            css.map((f) => `<link rel="stylesheet" href="${f}">`).join("") +
            `<script type="importmap">${JSON.stringify({ imports: modules })}</script>`,
        ),
      });
    }

    if (!files.includes(url.pathname)) return route.abort();

    return route.fulfill({
      contentType: mime[extname(url.pathname)],
      body: extractFile(archive, url.pathname.slice(1)),
    });
  });

  await page.addInitScript((theme) => Object.assign(window, { theme }), theme);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);

  if (errors.length) {
    throw new Error("Claude Desktop replay failed: " + errors.join(", "));
  }

  const viewport = await page.waitForFunction("window.viewport");
  const grid = (await viewport.jsonValue()) as Size;
  const frame = await draw(grid);

  await page.evaluate(
    ({ frame, interactive }) =>
      (
        window as unknown as {
          paint: (value: object, interactive: boolean) => void;
        }
      ).paint(frame, interactive),
    { frame, interactive },
  );

  await page.waitForFunction(() =>
    document
      .querySelector("[data-plugin-drawn]")
      ?.shadowRoot?.textContent.trim(),
  );

  if (discard) {
    await page
      .getByText("Discard changes in all", { exact: false })
      .last()
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
  }

  await page.evaluate(() => document.fonts.ready);
  if (errors.length) throw new Error(errors.join(", "));

  return { asset: modules.pane, grid };
}

/** Target controls by their mod key or a Playwright selector inside the pane. */
export function desktopDriver(page: Page, log: string): Driver {
  return {
    page,
    panel: page,
    locate: (value) =>
      /^[a-zA-Z][\w./-]*$/.test(value)
        ? page.locator(
            `[data-press-key="${value}"],[data-held-field="${value}"]`,
          )
        : page.locator(value),
    type: async (value) => {
      // Typing before autofocus lands can trigger pane shortcuts.
      await page
        .locator("input:focus,textarea:focus,[contenteditable=true]:focus")
        .first()
        .waitFor();

      await page.keyboard.type(value);
    },
    click: (element) => element.click(),
    hover: (element) => element.hover(),
    waitForAnimations: async () => {
      await waitForPanelAnimations(page);
      const error = await page.evaluate("window.captureError");
      if (typeof error === "string") throw new Error(error);
    },
    screenshot: (out, options) =>
      screenshotPanel(page, undefined, 1, out, options),
    log: async () =>
      (await readFile(log, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}
