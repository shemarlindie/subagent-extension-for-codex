import { cp, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import type { Page } from "@playwright/test";

import { captureRun, checkOptions } from "./capture-run.ts";
import { withPanel } from "./panel-video.ts";
import {
  captureOptions,
  captureSteps,
  hostSettings,
  runSteps,
  usage,
} from "./steps.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: captureOptions,
});

const steps = captureSteps(tokens);
const help = "npm run panel:screenshot -- [<link>] " + usage;

if (values.help) {
  console.log(help);
  process.exit(0);
}

if (positionals.length > 1) throw new Error(help);
await checkOptions(values);
const host = hostSettings(values.host);

const url = new URL(
  positionals[0] ?? "/?display=fullscreen",
  "http://127.0.0.1",
);

const [width, height] = values.size?.split("x").map(Number) ?? [];
const panelSize = values.size ? { width, height } : undefined;

if (values.task) {
  url.searchParams.set("dw_task", values.task);
  url.searchParams.set("dw_tab", "chat");

  if (!url.searchParams.has("display")) {
    url.searchParams.set("display", "fullscreen");
  }

  if (!url.searchParams.has("launch")) url.searchParams.set("launch", "global");
}

if (values.width) url.searchParams.set("width", values.width);
if (values.theme) url.searchParams.set("theme", values.theme);

if (values.base || values.task) {
  if (url.searchParams.get("data") === "live" || host?.source === "live") {
    throw new Error("Use fixtures with --base or --task.");
  }

  url.searchParams.set("data", "fixtures");
}

const path = url.pathname + url.search;

const LOG_POLL_MS = 250;
const LOG_POLLS = 20;

/** The dev host's Bridge log, newest first. */
const bridgeLog = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__?: { id: number }[] })
        .__SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__ ?? [],
  );

async function log(page: Page) {
  let entries = await bridgeLog(page);

  for (let poll = 0; poll < LOG_POLLS; poll += 1) {
    await page.waitForTimeout(LOG_POLL_MS);
    const next = await bridgeLog(page);
    if (next[0]?.id === entries[0]?.id) break;
    entries = next;
  }

  // Oldest first, in the order the panel made the calls.
  return entries.reverse();
}

async function capture(file?: string, root?: string) {
  if (root) {
    await symlink(resolve("node_modules"), join(root, "node_modules"));

    for (const name of ["dev", "vite.config.ts", "package.json"]) {
      await cp(name, join(root, name), { recursive: true });
    }
  }

  await withPanel(
    path,
    (session) =>
      runSteps(
        { ...session, log: () => log(session.page) },
        steps,
        Number(values.pad),
        file,
        !!root,
      ),
    { host, root, panelSize },
  );
}

await captureRun(
  {
    scene: "panel",
    options: values,
    report: { path, host, panelSize, steps, pad: values.pad },
  },
  capture,
);
