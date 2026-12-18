import type { Page } from "@playwright/test";

import type { Size } from "../../panel/capture/panel-layout.ts";
import { screenshotPanel } from "../../panel/capture/panel-screenshot.ts";
import { waitForPanelAnimations } from "../../panel/capture/panel-video.ts";
import type { Driver } from "../../panel/capture/steps.ts";
import { renderer } from "./renderer.ts";
import type { FixtureCall } from "./session.ts";

/** Replay a fixture drawing through the installed desktop renderer, offline. */
export async function desktop(
  page: Page,
  draw: (size: Size) => Promise<object>,
  theme: string,
  interactive: boolean,
) {
  const assets = await renderer();
  const origin = "https://mod.invalid";

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();

    if (url.pathname === "/") {
      return route.fulfill({ contentType: "text/html", body: assets.html });
    }

    const file = assets.file(url.pathname);

    return file ? route.fulfill(file) : route.abort();
  });

  // Code blocks read the browser theme independently of the pane.
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await page.addInitScript((theme) => Object.assign(window, { theme }), theme);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // The app logs errors it catches while rendering Markdown and code.
  const logged: string[] = [];
  consoleErrors.set(page, logged);

  page.on("console", (message) => {
    if (message.type() === "error") logged.push(message.text());
  });

  await page.goto(origin);

  if (errors.length) {
    throw new Error("Claude Desktop replay failed: " + errors.join(", "));
  }

  await page.evaluate("window.measured");
  const grid = await page.evaluate<Size>("window.viewport");
  const frame = await draw(grid);

  await paint(page, frame, interactive);

  await page.evaluate(() => document.fonts.ready);
  if (errors.length) throw new Error(errors.join(", "));

  return { asset: assets.asset, grid };
}

export async function paint(page: Page, frame: object, interactive: boolean) {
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
}

const consoleErrors = new WeakMap<Page, string[]>();

/** Markdown and code draw after the tree, once the app renders each leaf. */
async function leavesDrawn(page: Page) {
  const drawn = page.waitForFunction(() => {
    const roots: (Document | ShadowRoot)[] = [document];

    for (const root of roots) {
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) roots.push(element.shadowRoot);
      }

      for (const slot of root.querySelectorAll("slot[name^=leaf]")) {
        if (!(slot as HTMLSlotElement).assignedNodes().length) return false;
      }
    }

    return true;
  });

  // A leaf stays raw when the app's renderer throws, such as for a missing context.
  await drawn.catch(() => {
    const logged = [...new Set(consoleErrors.get(page))].join(", ");

    throw new Error(
      "Claude Desktop did not render every Markdown or code block." +
        (logged ? ` Console errors: ${logged}` : ""),
    );
  });
}

const CONTROL_KEY = /^[a-zA-Z][\w./-]*$/;

/** Show the selector each control accepts, including keys with punctuation. */
async function controlSelectors(page: Page) {
  const controls = await page
    .locator("[data-press-key],[data-held-field]")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        press: node.getAttribute("data-press-key"),
        field: node.getAttribute("data-held-field"),
        label: node.ariaLabel,
      })),
    );

  return controls.map(({ press, field, label }) => {
    const key = press ?? field ?? "";
    const attr = press ? "data-press-key" : "data-held-field";

    const selector = CONTROL_KEY.test(key)
      ? key
      : `[${attr}=${JSON.stringify(key)}]`;

    return label ? `${selector}  ${label}` : selector;
  });
}

/** Target controls by their mod key or a Playwright selector inside the pane. */
export function desktopDriver(page: Page, log: FixtureCall[]): Driver {
  return {
    page,
    panel: page,
    locate: (value) =>
      CONTROL_KEY.test(value)
        ? page.locator(
            `[data-press-key="${value}"],[data-held-field="${value}"]`,
          )
        : page.locator(value),
    controls: () => controlSelectors(page),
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
      await waitForPanelAnimations(page.locator("[data-plugin-drawn]"), 1000);
      const error = await page.evaluate("window.captureError");
      if (typeof error === "string") throw new Error(error);
    },
    screenshot: async (out, options) => {
      await leavesDrawn(page);

      return screenshotPanel(page, undefined, 1, out, options);
    },
    log: () => Promise.resolve(log),
  };
}
