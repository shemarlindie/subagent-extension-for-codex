import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { npmCommand } from "./npm.ts";

const exec = promisify(execFile);

/** Packs the existing build as npm would publish it and extracts it under root. */
export async function extractPackage(root: string) {
  await exec(process.execPath, [
    "scripts/assemble-release.mjs",
    "--host",
    "codex",
    "--out",
    join(root, "release"),
  ]);

  const { stdout } = await exec(
    ...npmCommand([
      "pack",
      join(root, "release/codex"),
      "--json",
      "--pack-destination",
      root,
    ]),
    { maxBuffer: 64 * 1024 * 1024 },
  );

  const [archive] = JSON.parse(stdout) as {
    filename: string;
    files: { path: string }[];
  }[];

  if (!archive) throw new Error("npm pack returned no archive.");
  // GNU tar treats a drive letter in an absolute archive path as a remote host.
  await exec("tar", ["-xzf", archive.filename], { cwd: root });

  return {
    pkg: join(root, "package"),
    files: archive.files.map((file) => file.path),
  };
}
