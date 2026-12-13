import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import type { Page } from "@playwright/test";

import { withBrowser } from "../../panel/capture/capture-browser.ts";
import { captureRun, checkOptions } from "../../panel/capture/capture-run.ts";
import { DEFAULT_SCALE, type Size } from "../../panel/capture/panel-layout.ts";
import {
  captureOptions,
  captureSteps,
  failurePath,
  hostSettings,
  runSteps,
  saveFailure,
  usage,
} from "../../panel/capture/steps.ts";
import { DEFAULT_THEME, DEFAULT_WIDTH } from "../../panel/presets.ts";
import { desktop, desktopDriver, paint } from "./desktop.ts";
import { drawing } from "./drawing.ts";
import { captureScenes, sceneTask } from "./scenes.ts";
import { baseBundle, cli, withSession } from "./session.ts";
import { terminal } from "./terminal.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    ...captureOptions,
    surface: { type: "string", default: "desktop" },
    tree: { type: "boolean" },
  },
});

const host = hostSettings(values.host);
const scenes = captureScenes(host?.launch === "global");

if (values.help) {
  console.log(
    "npm run mod:capture -- [scene] [--surface desktop|mobile|vscode|terminal] [--tree] " +
      usage +
      "\nScenes: " +
      Object.keys(scenes).join(", "),
  );

  process.exit(0);
}

const { surface, theme = DEFAULT_THEME, tree, task } = values;
const steps = captureSteps(tokens);

if (host?.source !== undefined && host.source !== "fixtures") {
  throw new Error("Claude Code captures use fixtures only.");
}

const tty = surface === "terminal";
const scene = positionals[0] ?? "task";

if (!Object.hasOwn(scenes, scene) || positionals.length > 1) {
  throw new Error("Choose a scene: " + Object.keys(scenes).join(", "));
}

if (!["desktop", "vscode", "mobile", "terminal"].includes(surface)) {
  throw new Error("Choose desktop, vscode, mobile or terminal.");
}

if (tty && (scene !== "task" || tree || task)) {
  throw new Error("The terminal supports the task screenshot only.");
}

if (task && positionals.length) {
  throw new Error("Choose a scene or --task, not both.");
}

if ((tty || tree) && steps.length) {
  throw new Error(
    "Use graphical mode for steps. Use --dir for terminal or tree output.",
  );
}

if (values.width !== undefined && (tty || tree)) {
  throw new Error(
    "Use --width for graphical screenshots or --size for exact dimensions.",
  );
}

await checkOptions(values);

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
let method = "Simulated " + surface + " using desktop replay";
if (tree) method = "CLI drawing";
else if (tty) method = "Terminal recording";
else if (surface === "desktop") method = "Desktop replay";

const report = {
  surface,
  method,
  theme,
  size,
  version: "",
  host,
  task,
  steps,
  pad: values.pad,
  renderer: undefined as Awaited<ReturnType<typeof desktop>> | undefined,
};

const route = task
  ? [{ wait: "task-back", absent: "Loading messages…" }]
  : scenes[scene as keyof typeof scenes];

function saveDrawing(file: string, frame: object) {
  return writeFile(
    file,
    JSON.stringify(
      frame,
      (key, value) => (key === "handle" ? undefined : value),
      2,
    ) + "\n",
  );
}

async function capture(file?: string, root?: string) {
  report.version ||= execFileSync(cli, ["--version"], {
    encoding: "utf8",
  }).trim();

  const bundle = root ? baseBundle(root) : undefined;

  const run = (page?: Page) =>
    withSession(
      theme,
      bundle,
      async (session) => {
        if (tty && page && file) {
          return writeFile(file, await terminal(page, session, size, theme));
        }

        const draw = async (grid: Size) => {
          let last: object | undefined;

          try {
            return await drawing(
              session,
              surface,
              grid,
              route,
              (tree) => {
                last = tree;
              },
              steps.length ? page : undefined,
            );
          } catch (error) {
            if (last) {
              const path = failurePath(steps, file, !!root);
              await saveDrawing(path + ".json", last).catch(console.error);

              if (page) {
                await paint(page, last, false).catch(console.error);
                await saveFailure(page, page, path);
              }
            }

            throw error;
          }
        };

        if (!page && file) return saveDrawing(file, await draw(size));

        if (!page) throw new Error("Missing capture page");

        const result = await desktop(
          page,
          draw,
          theme,
          scene === "discard",
          steps.length > 0,
        );

        const previous = report.renderer?.grid;

        if (
          previous &&
          (previous.width !== result.grid.width ||
            previous.height !== result.grid.height)
        ) {
          throw new Error("Renderer dimensions changed between captures");
        }

        report.renderer = result;

        await runSteps(
          desktopDriver(page, session.log),
          steps,
          Number(values.pad),
          file,
          !!root,
        );
      },
      { host, task: task ?? sceneTask(scene) },
    );

  if (tree) return run();

  await withBrowser(undefined, async (browser) => {
    const page = await browser.newPage({
      viewport: tty ? { width: width * 12, height: height * 22 } : size,
      deviceScaleFactor: DEFAULT_SCALE,
      reducedMotion: "reduce",
    });

    page.setDefaultTimeout(8000);
    await run(page);
  });
}

await captureRun({ scene, options: values, tree, report }, capture);
