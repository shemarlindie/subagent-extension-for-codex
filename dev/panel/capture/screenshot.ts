import type { Page } from "@playwright/test";

import { CLAUDE_CODE } from "../presets.ts";
import {
  captureRun,
  captureSurface,
  type CaptureRequest,
} from "./capture-run.ts";
import { preparePanelHost } from "./comparison-sources.ts";
import { withPanel } from "./panel-video.ts";
import { runSteps } from "./steps.ts";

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

/** Capture a dev host link or open a Codex fixture by task ID. */
export async function captureHost(
  { values, host, steps }: CaptureRequest,
  link?: string,
) {
  const url = new URL(link ?? "/?display=fullscreen", "http://127.0.0.1");

  const [width, height] = values.size?.split("x").map(Number) ?? [];
  const panelSize = values.size ? { width, height } : undefined;

  if (values.task) {
    url.searchParams.set("dw_task", values.task);
    url.searchParams.set("dw_tab", "chat");

    if (!url.searchParams.has("display")) {
      url.searchParams.set("display", "fullscreen");
    }

    if (!url.searchParams.has("launch")) {
      url.searchParams.set("launch", "global");
    }
  }

  if (values.width) url.searchParams.set("width", values.width);
  if (values.theme) url.searchParams.set("theme", values.theme);

  if (values.base || values.task) {
    if (url.searchParams.get("data") === "live" || host?.source === "live") {
      throw new Error("Use fixtures with --base or --task.");
    }

    url.searchParams.set("data", "fixtures");
  }

  const surface = captureSurface(url.searchParams.get("surface"));

  if (values.surface && values.surface !== surface) {
    throw new Error("The link and --surface select different panels.");
  }

  if (values.base && surface === CLAUDE_CODE) {
    throw new Error(
      "Use --surface claude-code without a link to compare Claude Code screenshots.",
    );
  }

  const path = url.pathname + url.search;

  async function capture(file?: string, root?: string) {
    if (root) await preparePanelHost(root);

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
      report: { surface, path, host, panelSize, steps, pad: values.pad },
    },
    capture,
  );
}
