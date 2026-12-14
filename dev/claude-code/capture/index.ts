import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import { withBrowser } from "../../panel/capture/capture-browser.ts";
import {
  captureRun,
  type CaptureRequest,
} from "../../panel/capture/capture-run.ts";
import { DEFAULT_SCALE, type Size } from "../../panel/capture/panel-layout.ts";
import {
  failurePath,
  runSteps,
  saveFailure,
} from "../../panel/capture/steps.ts";
import {
  CLAUDE_CODE,
  DEFAULT_THEME,
  DEFAULT_WIDTH,
} from "../../panel/presets.ts";
import { desktop, desktopDriver, paint } from "./desktop.ts";
import { drawing } from "./drawing.ts";
import { captureScenes, sceneTask } from "./scenes.ts";
import { baseBundle, cli, withSession } from "./session.ts";
import { terminal } from "./terminal.ts";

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

function resolveScene(
  { host, values }: CaptureRequest,
  platform: string,
  name?: string,
) {
  const scenes = captureScenes(host?.launch === "global");

  if (host?.source !== undefined && host.source !== "fixtures") {
    throw new Error("Claude Code captures use fixtures only.");
  }

  const { task, tree } = values;
  const scene = name ?? "task";

  if (!Object.hasOwn(scenes, scene)) {
    throw new Error("Choose a scene: " + Object.keys(scenes).join(", "));
  }

  if (!["desktop", "vscode", "mobile", "terminal"].includes(platform)) {
    throw new Error("Choose desktop, vscode, mobile or terminal.");
  }

  if (platform === "terminal" && (scene !== "task" || tree || task)) {
    throw new Error("The terminal supports the task screenshot only.");
  }

  if (task && name !== undefined) {
    throw new Error("Choose a scene or --task, not both.");
  }

  const route = task
    ? [{ wait: "task-back", absent: "Loading messages…" }]
    : scenes[scene as keyof typeof scenes];

  return { scene, route };
}

function captureSize({ values, steps }: CaptureRequest, tty: boolean) {
  const { tree } = values;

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

  return { width, height };
}

/** Capture a prepared scene or task in an isolated Claude Code CLI session. */
export async function captureClaudeCode(
  request: CaptureRequest,
  name?: string,
) {
  const { values, host, steps } = request;

  const { platform = "desktop", theme = DEFAULT_THEME, tree, task } = values;

  const { scene, route } = resolveScene(request, platform, name);
  const tty = platform === "terminal";
  const size = captureSize(request, tty);

  let method = "Simulated " + platform + " using desktop replay";
  if (tree) method = "CLI drawing";
  else if (tty) method = "Terminal recording";
  else if (platform === "desktop") method = "Desktop replay";

  const report = {
    surface: CLAUDE_CODE,
    platform,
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
                platform,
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

    await withBrowser(
      undefined,
      async (browser) => {
        const page = await browser.newPage({
          viewport: tty
            ? { width: size.width * 12, height: size.height * 22 }
            : size,
          deviceScaleFactor: DEFAULT_SCALE,
          reducedMotion: "reduce",
        });

        page.setDefaultTimeout(8000);
        await run(page);
      },
      { reducedMotion: true },
    );
  }

  await captureRun({ scene, options: values, report }, capture);
}
