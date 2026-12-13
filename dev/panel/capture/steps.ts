import { writeFile } from "node:fs/promises";

import type { FrameLocator, Locator, Page } from "@playwright/test";

import type { ScreenshotOptions } from "./panel-screenshot.ts";

const step = { type: "string", multiple: true } as const;

const actions = {
  click: step,
  hover: step,
  wait: step,
  "wait-hidden": step,
  type: step,
  press: step,
  target: step,
  out: step,
  aria: step,
  log: step,
  inspect: { type: "boolean", multiple: true },
} as const;

export const captureOptions = {
  ...actions,
  pad: { type: "string", default: "0" },
  host: { type: "string" },
  task: { type: "string" },
  width: { type: "string" },
  size: { type: "string" },
  theme: { type: "string" },
  base: { type: "string" },
  dir: { type: "string" },
  help: { type: "boolean" },
} as const;

export const usage = `[--task <fixture-id>] [--width <px>|--size WxH] [--theme light|dark] [--host '<json>']
  [--click|--hover|--wait|--wait-hidden <selector>] [--type <text>] [--press <key>]
  [--target <selector>] [--pad <px>] [--inspect] [--aria|--log|--out <file>]...
  [--base <ref>] [--dir <folder>]
Run npm run panel:fixtures for task IDs. See docs/ui-verification.md.`;

type Action = keyof typeof actions;

type Step = { action: Action; value: string };

export function captureSteps(
  tokens: readonly { kind: string; name?: string; value?: string }[],
) {
  const steps: Step[] = [];

  for (const token of tokens) {
    if (
      token.kind === "option" &&
      token.name &&
      Object.hasOwn(actions, token.name)
    ) {
      steps.push({ action: token.name as Action, value: token.value ?? "" });
    }
  }

  return steps;
}

export function hostSettings(json?: string) {
  if (json === undefined) return;
  const host = JSON.parse(json) as Record<string, unknown> | null;

  if (!host || typeof host !== "object" || Array.isArray(host)) {
    throw new Error("Use a JSON object for --host.");
  }

  return host;
}

export type Driver = {
  page: Page;
  panel: FrameLocator | Page;
  locate?: (selector: string) => Locator;
  type?: (value: string) => Promise<void>;
  click: (element: Locator) => Promise<void>;
  hover: (element: Locator) => Promise<void>;
  waitForAnimations: () => Promise<void>;
  screenshot: (out: string, options: ScreenshotOptions) => Promise<void>;
  log: () => Promise<unknown>;
};

/** Replay the same ordered actions in the Codex iframe or the desktop pane. */
export async function runSteps(
  {
    page,
    panel,
    locate = (selector) => panel.locator(selector),
    type = (value) => page.keyboard.type(value),
    click,
    hover,
    waitForAnimations,
    screenshot,
    log,
  }: Driver,
  steps: Step[],
  pad: number,
  final?: string,
  base = false,
) {
  page.setDefaultTimeout(10000);

  const tree = () => panel.locator("body").ariaSnapshot({ timeout: 2000 });
  let target: Locator | undefined;

  const save = async (file: string, content: string) => {
    await writeFile(file, content);
    console.log(file);
  };

  const run: Record<Action, (value: string) => Promise<unknown> | void> = {
    click: (value) => click(locate(value)),
    hover: (value) => hover(locate(value)),
    wait: (value) => locate(value).waitFor(),
    "wait-hidden": (value) =>
      locate(value)
        .filter({ visible: true })
        .first()
        .waitFor({ state: "hidden" }),
    type,
    press: (value) => page.keyboard.press(value),
    target: (value) => {
      target = value ? locate(value) : undefined;
    },
    out: (file) => screenshot(base && final ? final : file, { target, pad }),
    aria: async (file) => save(file, await tree()),
    inspect: async () => console.log(await tree()),
    log: async (file) =>
      save(file, JSON.stringify(await log(), null, 2) + "\n"),
  };

  const output = ({ action }: Step) =>
    ["out", "aria", "log", "inspect"].includes(action);

  const first = steps.find((s) => output(s) && s.value);

  try {
    for (const step of steps) {
      const { action, value } = step;
      // A targeted screenshot can scroll the pane. Replay it on both sides.
      if (base && output(step) && action !== "out") continue;

      if (action === "click" || action === "hover" || output(step)) {
        await waitForAnimations();
      }

      await run[action](value);
    }

    if (final) {
      await waitForAnimations();

      // Put looping indicators on the same frame without resetting scroll timelines.
      await panel.locator("body").evaluate(() => {
        for (const animation of document.getAnimations()) {
          if (
            animation.timeline instanceof DocumentTimeline &&
            animation.effect?.getComputedTiming().endTime === Infinity
          ) {
            animation.pause();
            animation.currentTime = 0;
          }
        }
      });

      await run.out(final);
    }
  } catch (error) {
    const path =
      (base ? final : (first?.value ?? final))?.replace(
        /(\.[^./]*)?$/,
        "-failure",
      ) ?? "capture-failure";

    await page
      .screenshot({ path: path + ".png", fullPage: true })
      .then(() => console.error("Saved " + path + ".png"))
      .catch(() => {});

    await tree()
      .then((t) => save(path + ".yml", t))
      .catch(() => {});

    throw error;
  }
}
