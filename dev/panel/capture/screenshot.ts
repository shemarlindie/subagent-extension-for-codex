// Opens a dev host link, runs steps in order, and saves 2x PNGs of the panel or
// a --target in it, or its accessibility tree as text:
// npm run panel:screenshot -- "<link>" [--click|--hover|--wait <selector>]
//   [--type <text>] [--press <key>] [--target <selector>] [--pad <px>]
//   (--out <file.png> | --aria <file.yml>)...
// Selectors are Playwright selectors in the panel. See
// docs/ui-verification.md#screenshot-command.
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import type { FrameLocator } from "@playwright/test";

import { withPanel } from "./panel-video.ts";

const USAGE =
  'Usage: npm run panel:screenshot -- "<link>" [--click|--hover|--wait <selector>] [--type <text>] [--press <key>] [--target <selector>] [--pad <px>] (--out <file.png> | --aria <file.yml>)...';

// Fails a step that can't find its element in time, such as a wrong selector.
const STEP_TIMEOUT_MS = 10_000;

const STEPS = [
  "click",
  "hover",
  "wait",
  "type",
  "press",
  "out",
  "aria",
] as const;

type Step = (typeof STEPS)[number];

const isStep = (name: string): name is Step =>
  (STEPS as readonly string[]).includes(name);

const step = { type: "string", multiple: true } as const;

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    click: step,
    hover: step,
    wait: step,
    type: step,
    press: step,
    out: step,
    aria: step,
    target: { type: "string" },
    pad: { type: "string", default: "0" },
  },
});

const [link] = positionals;
const { target } = values;
const pad = Number(values.pad);

const steps = tokens.flatMap((token) =>
  token.kind === "option" && isStep(token.name)
    ? [{ action: token.name, value: token.value }]
    : [],
);

const [firstCapture] = steps.filter(
  ({ action }) => action === "out" || action === "aria",
);

if (!link || positionals.length > 1 || !firstCapture) throw new Error(USAGE);

// Accepts a full dev host URL or just its path and query.
const url = new URL(link, "http://127.0.0.1");

const panelTree = (panel: FrameLocator) =>
  panel.locator("body").ariaSnapshot({ timeout: 2000 });

await withPanel(
  `${url.pathname}${url.search}`,
  async ({ page, panel, click, hover, waitForAnimations, screenshot }) => {
    page.setDefaultTimeout(STEP_TIMEOUT_MS);

    const shotTarget = target === undefined ? undefined : panel.locator(target);

    // Pointer steps and captures wait for animations first, since rows can
    // still move after a change, such as a cleared search.
    const run: Record<Step, (value: string) => Promise<unknown>> = {
      click: async (selector) => {
        await waitForAnimations();
        await click(panel.locator(selector));
      },
      hover: async (selector) => {
        await waitForAnimations();
        await hover(panel.locator(selector));
      },
      wait: (selector) => panel.locator(selector).waitFor(),
      type: (text) => page.keyboard.type(text),
      press: (key) => page.keyboard.press(key),
      out: async (file) => {
        await waitForAnimations();
        await screenshot(file, { target: shotTarget, pad });
      },
      aria: async (file) => {
        await waitForAnimations();
        await writeFile(file, await panelTree(panel));
        console.log(file);
      },
    };

    try {
      for (const { action, value } of steps) await run[action](value);
    } catch (error) {
      // Show the state and the panel's real roles and names, which help fix a
      // selector without another run.
      const failure = firstCapture.value.replace(/(\.[^./]*)?$/, "-failure");
      await page.screenshot({ path: `${failure}.png`, fullPage: true });
      console.error(`Saved the page at the failure to ${failure}.png`);

      const tree = await panelTree(panel).catch(() => undefined);

      if (tree !== undefined) {
        await writeFile(`${failure}.yml`, tree);
        console.error(`Saved the panel's accessibility tree to ${failure}.yml`);
      }

      throw error;
    }
  },
);
