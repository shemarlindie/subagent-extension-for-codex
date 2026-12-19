import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { DEFAULT_WIDTH } from "../presets.ts";
import { captureSurface, checkOptions } from "./capture-run.ts";
import { withComparison } from "./comparison.ts";
import { playActions, withPanel } from "./panel-video.ts";
import {
  captureOptions,
  captureSteps,
  interactionOptions,
  interactions,
} from "./steps.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    ...interactionOptions,
    size: captureOptions.size,
    width: captureOptions.width,
    dir: captureOptions.dir,
    base: captureOptions.base,
    start: { type: "string" },
    help: captureOptions.help,
    play: { type: "string", default: "0" },
  },
});

const usage =
  "npm run panel:record -- <fixture-link> --dir <folder> [--size WxH|--width px] [--play ms] [--base ref [--start ms]] [--click|--hover|--wait|--wait-hidden <selector>] [--type <text>] [--press <key>]";

if (values.help) {
  console.log(`${usage}
Without --base, --play sets the minimum recording duration in milliseconds.
With --base, --start sets the fixture time (default 0 ms).
Use --play 0 (default) to freeze that time or --play <ms> to advance it.`);

  process.exit(0);
}

const [link] = positionals;
const out = values.dir;
if (!out || !link || positionals.length !== 1) throw new Error(usage);
await checkOptions({ ...values, pad: "0" });
const playMs = Number(values.play);

if (!Number.isFinite(playMs) || playMs < 0) {
  throw new Error("Use a nonnegative --play duration.");
}

const url = new URL(link, "http://127.0.0.1");
captureSurface(url.searchParams.get("surface"));

if (url.searchParams.get("data") === "live") {
  throw new Error("Record fixtures only.");
}

url.searchParams.set("data", "fixtures");

if (!url.searchParams.has("display")) {
  url.searchParams.set("display", "fullscreen");
}

const path = url.pathname + url.search;

const [width = 0, height = 0] = (
  values.size ?? (values.width ?? DEFAULT_WIDTH) + "x900"
)
  .split("x")
  .map(Number);

const size = { width, height };

async function perform(session: Parameters<typeof interactions>[0]) {
  const run = interactions(session);
  session.page.setDefaultTimeout(10000);

  for (const { action, value } of captureSteps(tokens)) {
    if (Object.hasOwn(run, action)) {
      await run[action as keyof typeof run](value);
    }
  }
}

if (values.base) {
  const startMs = Number(values.start ?? 0);

  if (!Number.isFinite(startMs) || startMs < 0) {
    throw new Error("Use a nonnegative --start time.");
  }

  await withComparison({
    sides: [
      { label: values.base, color: "#6453a2", source: { ref: values.base } },
      { label: "Working tree", color: "#23745c" },
    ],
    path,
    size,
    out,
    clock: { startMs },
    playMs,
    scenario: async (session) => {
      await session.play(() => perform(session));
      await session.still();
    },
  });
} else {
  if (values.start !== undefined) throw new Error("--start requires --base.");
  await mkdir(out, { recursive: true });

  await withPanel(
    path,
    (session) =>
      session.record(join(out, "panel.mp4"), () =>
        playActions(session.page, playMs, () => perform(session)),
      ),
    { panelSize: size, scale: 1 },
  );
}
