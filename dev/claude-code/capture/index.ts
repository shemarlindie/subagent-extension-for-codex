import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { Browser } from "@playwright/test";

import { withBrowser } from "../../panel/capture/capture-browser.ts";
import {
  withCleanup,
  withTempDir,
} from "../../panel/capture/capture-cleanup.ts";
import {
  checkoutState,
  resolveCommit,
} from "../../panel/capture/comparison-sources.ts";
import { DEFAULT_SCALE, type Size } from "../../panel/capture/panel-layout.ts";
import {
  DEFAULT_THEME,
  DEFAULT_WIDTH,
  PANEL_THEMES,
  PANEL_WIDTHS,
} from "../../panel/presets.ts";
import { compare } from "./compare.ts";
import { desktop } from "./desktop.ts";
import { drawing } from "./drawing.ts";
import { scenes } from "./scenes.ts";
import { baseBundle, cli, withSession } from "./session.ts";
import { terminal } from "./terminal.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    surface: { type: "string", default: "desktop" },
    theme: { type: "string", default: DEFAULT_THEME },
    width: { type: "string" },
    size: { type: "string" },
    base: { type: "string" },
    tree: { type: "boolean" },
    out: {
      type: "string",
      default: ".subagent-extension-for-codex/mod-captures",
    },
  },
});

const { surface, theme, tree } = values;
const tty = surface === "terminal";
const scene = positionals[0] ?? "task";

if (!Object.hasOwn(scenes, scene) || positionals.length > 1) {
  throw new Error("Choose a scene: " + Object.keys(scenes).join(", "));
}

if (
  !["terminal", "desktop", "mobile", "vscode"].includes(surface) ||
  !Object.hasOwn(PANEL_THEMES, theme)
) {
  throw new Error(
    "Use desktop, vscode, mobile or terminal with light or dark.",
  );
}

if (tty && (scene !== "task" || tree)) {
  throw new Error("The terminal supports the task screenshot only.");
}

if (values.width !== undefined) {
  if (tty || tree || values.size !== undefined) {
    throw new Error(
      "Use --width for graphical screenshots or --size for exact dimensions.",
    );
  }

  if (!PANEL_WIDTHS.includes(values.width)) {
    throw new Error("Choose a width in pixels: " + PANEL_WIDTHS.join(", "));
  }
}

const bounds = {
  terminal: ["160x45", 120, 220, 45, 80],
  drawing: ["55x43", 20, 200, 10, 100],
  pixels: [(values.width ?? DEFAULT_WIDTH) + "x900", 300, 1600, 480, 1800],
} as const;

const graphical = tree ? bounds.drawing : bounds.pixels;

const [fallback, minWidth, maxWidth, minHeight, maxHeight] = tty
  ? bounds.terminal
  : graphical;

const dimensions = values.size ?? fallback;
const [width = 0, height = 0] = dimensions.split("x").map(Number);

if (
  !/^\d+x\d+$/.test(dimensions) ||
  width < minWidth ||
  width > maxWidth ||
  height < minHeight ||
  height > maxHeight
) {
  const unit = tree || tty ? "columns and rows" : "pixels";
  throw new Error(
    `Use ${minWidth}x${minHeight} to ${maxWidth}x${maxHeight} in ${unit}.`,
  );
}

const size = { width, height };
const version = execFileSync(cli, ["--version"], { encoding: "utf8" }).trim();

const base = values.base && (await resolveCommit(values.base));
const source = await checkoutState(".");

let method = "Simulated " + surface + " using desktop replay";
if (tree) method = "CLI drawing";
else if (tty) method = "Terminal recording";
else if (surface === "desktop") method = "Desktop replay";

await mkdir(values.out, { recursive: true });
const out = await mkdtemp(join(values.out, scene + "-"));
console.log(method, out);
let renderer: Awaited<ReturnType<typeof desktop>> | undefined;

async function capture(browser?: Browser, bundle?: string) {
  const page = await browser?.newPage({
    viewport: tty ? { width: width * 12, height: height * 22 } : size,
    deviceScaleFactor: DEFAULT_SCALE,
    reducedMotion: "reduce",
  });

  page?.setDefaultTimeout(8000);

  return withCleanup(
    () =>
      withSession(theme, bundle, async (session) => {
        if (tty && page) return terminal(page, session, size, theme);

        const draw = (grid: Size) =>
          drawing(session, surface, grid, scenes[scene as keyof typeof scenes]);

        if (!page) {
          return Buffer.from(
            JSON.stringify(
              await draw(size),
              (key, value) => (key === "handle" ? undefined : value),
              2,
            ) + "\n",
          );
        }

        const result = await desktop(page, draw, theme, scene === "discard");

        if (
          renderer &&
          (renderer.grid.width !== result.grid.width ||
            renderer.grid.height !== result.grid.height)
        ) {
          throw new Error("Renderer dimensions changed between captures");
        }

        renderer = result;

        return page.screenshot({ animations: "disabled", caret: "hide" });
      }),
    async () => page?.close(),
  );
}

const report = { scene, surface, method, theme, size, version, source, base };
const ext = tree ? ".json" : ".png";

let stage = "browser";
let changed: boolean | undefined;
let pixels: number | undefined;

async function run(browser?: Browser) {
  stage = "working tree";
  const after = await capture(browser);
  await writeFile(join(out, base ? "after" + ext : scene + ext), after);
  if (!base) return;

  stage = "base revision";

  // Keep the base build below this checkout so it resolves the same dependencies.
  const before = await withTempDir(
    "mod-base-",
    async (dir) => capture(browser, await baseBundle(dir, base)),
    ".subagent-extension-for-codex",
  );

  await writeFile(join(out, "before" + ext), before);
  stage = "comparison";
  changed = !before.equals(after);

  if (browser && changed) {
    const result = await compare(browser, before, after);
    pixels = result.changed;
    changed = pixels > 0;
    if (changed) await writeFile(join(out, "diff.png"), result.diff);
  }

  console.log(scene, changed ? "changed" : "unchanged");
}

try {
  if (tree) await run();
  else await withBrowser(undefined, run);
  stage = "";
} finally {
  await writeFile(
    join(out, "report.json"),
    JSON.stringify(
      { ...report, renderer, changed, pixels, failedAt: stage || undefined },
      null,
      2,
    ) + "\n",
  );
}
