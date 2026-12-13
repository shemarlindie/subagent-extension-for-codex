import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { DEFAULT_WIDTH } from "../presets.ts";
import { checkOptions } from "./capture-run.ts";
import { withPanel } from "./panel-video.ts";
import { captureOptions, interactionOptions, interactions } from "./steps.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    ...interactionOptions,
    size: captureOptions.size,
    width: captureOptions.width,
    dir: captureOptions.dir,
    help: captureOptions.help,
    play: { type: "string", default: "0" },
  },
});

const usage =
  "npm run panel:record -- <fixture-link> --dir <folder> [--size WxH|--width px] [--play ms] [--click|--hover|--wait|--wait-hidden <selector>] [--type <text>] [--press <key>]";

if (values.help) {
  console.log(usage);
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

  for (const token of tokens) {
    if (token.kind === "option" && Object.hasOwn(run, token.name)) {
      await run[token.name as keyof typeof run](token.value ?? "");
    }
  }
}

await mkdir(out, { recursive: true });

await withPanel(
  path,
  async (session) => {
    await session.record(join(out, "panel.mp4"), async () => {
      await session.page.waitForTimeout(500);

      await Promise.all([
        perform(session),
        session.page.waitForTimeout(playMs),
      ]);

      await session.page.waitForTimeout(800);
    });
  },
  { panelSize: size, scale: 1 },
);
