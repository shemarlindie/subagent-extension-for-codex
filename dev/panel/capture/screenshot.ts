// Opens a dev host link, runs steps in order, and saves 2x PNGs of the panel or
// a --target in it, its accessibility tree as text, or the host's Bridge log:
// npm run panel:screenshot -- "<link>" [--host '<json>']
//   [--click|--hover|--wait <selector>] [--type <text>] [--press <key>]
//   [--target <selector>] [--pad <px>]
//   (--out <file.png> | --aria <file.yml> | --log <file.json>)...
// Selectors are Playwright selectors in the panel. See
// docs/ui-verification.md#screenshot-command.
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import type { FrameLocator, Locator, Page } from "@playwright/test";

import { withPanel } from "./panel-video.ts";

const USAGE =
  "Usage: npm run panel:screenshot -- \"<link>\" [--host '<json>'] [--click|--hover|--wait <selector>] [--type <text>] [--press <key>] [--target <selector>] [--pad <px>] (--out <file.png> | --aria <file.yml> | --log <file.json>)...";

// Fails a step that can't find its element in time, such as a wrong selector.
const STEP_TIMEOUT_MS = 10_000;

const STEPS = [
  "click",
  "hover",
  "wait",
  "type",
  "press",
  "target",
  "out",
  "aria",
  "log",
] as const;

type Step = (typeof STEPS)[number];

const isStep = (name: string): name is Step =>
  (STEPS as readonly string[]).includes(name);

const step = { type: "string", multiple: true } as const;

/** Dev host settings from `--host`, such as `{"planUsage":"limited"}`. */
function hostSettings(json: string) {
  const settings: unknown = JSON.parse(json);

  if (
    typeof settings !== "object" ||
    settings === null ||
    Array.isArray(settings)
  ) {
    throw new Error("--host must be a JSON object of dev host settings");
  }

  return settings as Record<string, unknown>;
}

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    click: step,
    hover: step,
    wait: step,
    type: step,
    press: step,
    target: step,
    out: step,
    aria: step,
    log: step,
    pad: { type: "string", default: "0" },
    host: { type: "string" },
  },
});

const [link] = positionals;
const pad = Number(values.pad);
const host = values.host === undefined ? undefined : hostSettings(values.host);

const steps = tokens.flatMap((token) =>
  token.kind === "option" && isStep(token.name)
    ? [{ action: token.name, value: token.value }]
    : [],
);

const [firstCapture] = steps.filter(
  ({ action }) => action === "out" || action === "aria" || action === "log",
);

if (!link || positionals.length > 1 || !firstCapture) throw new Error(USAGE);

// Accepts a full dev host URL or just its path and query.
const url = new URL(link, "http://127.0.0.1");

const LOG_POLL_MS = 250;
const LOG_POLLS = 20;

/** The dev host's Bridge log, newest first. */
const bridgeLog = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__?: { id: number }[] })
        .__SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__ ?? [],
  );

const panelTree = (panel: FrameLocator) =>
  panel.locator("body").ariaSnapshot({ timeout: 2000 });

await withPanel(
  `${url.pathname}${url.search}`,
  async ({ page, panel, click, hover, waitForAnimations, screenshot }) => {
    page.setDefaultTimeout(STEP_TIMEOUT_MS);

    // Each --target sets the area of the captures after it.
    let shotTarget: Locator | undefined;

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
      target: (selector) => {
        shotTarget = panel.locator(selector);

        return Promise.resolve();
      },
      out: async (file) => {
        await waitForAnimations();
        await screenshot(file, { target: shotTarget, pad });
      },
      aria: async (file) => {
        await waitForAnimations();
        await writeFile(file, await panelTree(panel));
        console.log(file);
      },
      // A host call can land just after the step that made it, so wait until
      // no entry arrives for a poll, up to 5 seconds.
      log: async (file) => {
        let entries = await bridgeLog(page);

        for (let poll = 0; poll < LOG_POLLS; poll += 1) {
          await page.waitForTimeout(LOG_POLL_MS);
          const next = await bridgeLog(page);
          if (next[0]?.id === entries[0]?.id) break;
          entries = next;
        }

        // Oldest first, in the order the panel made the calls.
        const ordered = [...entries].reverse();
        await writeFile(file, `${JSON.stringify(ordered, null, 2)}\n`);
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
  { host },
);
