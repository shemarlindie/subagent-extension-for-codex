import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, expect, test } from "vitest";

import { codexUpgradeInfo } from "./upgrade.ts";

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "codex-upgrade-")));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function file(path: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "#!/bin/sh\nexit 1\n");
  await chmod(path, 0o755);

  return path;
}

async function link(path: string, target: string) {
  await mkdir(dirname(path), { recursive: true });
  await symlink(target, path);

  return path;
}

const info = (selected: string, ...path: string[]) =>
  codexUpgradeInfo(selected, { PATH: path.join(":") }, "darwin");

test.skipIf(process.platform === "win32")(
  "Homebrew commands target the worker's prefix and refuse unproven paths",
  async () => {
    const prefix = join(root, "brew's prefix");
    const binary = await file(join(prefix, "Caskroom/codex/0.172.0/bin/codex"));
    await link(join(prefix, "bin/codex"), binary);
    const manager = await file(join(prefix, "bin/brew"));

    // Another prefix's brew comes first on PATH.
    const other = join(root, "other");
    await file(join(other, "bin/brew"));

    const ready = await info(binary, join(other, "bin"), join(prefix, "bin"));

    expect(ready.command).toBe(
      `'${root}/brew'\\''s prefix/bin/brew' upgrade --cask codex`,
    );

    const pinned = await info(binary, dirname(binary));
    expect(pinned).toMatchObject({ installation: "Homebrew" });
    expect(pinned.command).toBeUndefined();

    await rm(manager);
    expect((await info(binary, join(prefix, "bin"))).command).toBeUndefined();
  },
);

test.skipIf(process.platform === "win32")(
  "npm commands target a global prefix and never a project package",
  async () => {
    const global = join(root, "global");

    const launcher = await file(
      join(global, "lib/node_modules/@openai/codex/bin/codex.js"),
    );

    await link(join(global, "bin/codex"), launcher);

    expect((await info(launcher, join(global, "bin"))).command).toBe(
      `npm install --global --prefix '${global}' @openai/codex@latest`,
    );

    // A project named lib has the global layout, but its launcher is local.
    const project = await file(
      join(root, "lib/node_modules/@openai/codex/bin/codex.js"),
    );

    const bin = join(root, "lib/node_modules/.bin");
    await link(join(bin, "codex"), project);

    const local = await info(project, bin);
    expect(local).toMatchObject({ installation: "Node package" });
    expect(local.command).toBeUndefined();
  },
);

test.skipIf(process.platform === "win32")(
  "other installations get guidance without a command",
  async () => {
    const binary = await file(join(root, "tools/codex"));

    expect(await info(binary, dirname(binary))).toEqual({
      installation: "Unidentified",
      note: expect.stringContaining("installer or package manager"),
    });

    expect((await info(binary, join(root, "elsewhere"))).note).toContain(
      "changed while checking",
    );
  },
);
