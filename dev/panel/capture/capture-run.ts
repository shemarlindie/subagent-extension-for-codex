import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { parseArgs } from "node:util";

import { PANEL_THEMES, PANEL_WIDTHS } from "../presets.ts";
import { withBrowser } from "./capture-browser.ts";
import { withTempDir } from "./capture-cleanup.ts";
import { compare } from "./compare.ts";
import { checkoutState, resolveCommit } from "./comparison-sources.ts";
import type { captureOptions } from "./steps.ts";

type Options = ReturnType<
  typeof parseArgs<{ options: typeof captureOptions }>
>["values"];

export async function checkOptions({ width, theme, task, size, pad }: Options) {
  if (!Number.isFinite(Number(pad)) || Number(pad) < 0) {
    throw new Error("Use a nonnegative --pad.");
  }

  if (size !== undefined && !/^\d+x\d+$/.test(size)) {
    throw new Error("Use --size WIDTHxHEIGHT.");
  }

  if (width !== undefined && size !== undefined) {
    throw new Error("Choose --width or --size.");
  }

  if (width !== undefined && !PANEL_WIDTHS.includes(width)) {
    throw new Error("Choose a width in pixels: " + PANEL_WIDTHS.join(", "));
  }

  if (theme !== undefined && !Object.hasOwn(PANEL_THEMES, theme)) {
    throw new Error("Choose light or dark.");
  }

  if (task !== undefined) {
    const { previewTasks } = await import("../scenarios/fixtures.ts");

    if (!previewTasks.some((t) => t.id === task)) {
      throw new Error("Unknown task. Run npm run panel:fixtures for IDs.");
    }
  }
}

type Run = {
  scene: string;
  options: Options;
  tree?: boolean;
  report: Record<string, unknown>;
};

/** Compare the final view using one fixture setup and this checkout's dependencies. */
export async function captureRun(
  { scene, options, tree, report }: Run,
  capture: (file?: string, root?: string) => Promise<void>,
) {
  if (
    !options.base &&
    !options.dir &&
    (options.out || options.aria || options.inspect || options.log)
  ) {
    return capture();
  }

  const dir = options.dir ?? ".subagent-extension-for-codex/captures";
  const base = options.base && (await resolveCommit(options.base));
  const source = await checkoutState(".");
  await mkdir(dir, { recursive: true });
  const out = await mkdtemp(join(dir, scene + "-"));
  console.log(out);
  const ext = tree ? ".json" : ".png";
  const after = join(out, (base ? "after" : scene) + ext);
  const before = join(out, "before" + ext);
  let stage = "working tree";
  let changed: boolean | undefined;
  let pixels: number | undefined;

  try {
    await capture(after);

    if (base) {
      stage = "base revision";

      await withTempDir(
        "capture-base-",
        async (root) => {
          const archive = join(root, "source.tar");

          execFileSync("git", [
            "archive",
            "--output",
            archive,
            base,
            "src",
            "assets",
            "migrations",
            "tsconfig*.json",
          ]);

          execFileSync("tar", ["-xf", archive, "-C", root]);
          await capture(before, root);
        },
        ".subagent-extension-for-codex",
      );

      stage = "comparison";

      const a = await readFile(before);
      const b = await readFile(after);

      changed = !a.equals(b);

      if (!tree && changed) {
        const result = await withBrowser(undefined, (browser) =>
          compare(browser, a, b),
        );

        pixels = result.changed;
        changed = pixels > 0;
        if (changed) await writeFile(join(out, "diff.png"), result.diff);
      }

      console.log(scene, changed ? "changed" : "unchanged");
    }

    stage = "";
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    await writeFile(
      join(out, "report.json"),
      JSON.stringify(
        {
          ...report,
          scene,
          source,
          base,
          changed,
          pixels,
          failedAt: stage || undefined,
        },
        null,
        2,
      ) + "\n",
    );
  }
}
