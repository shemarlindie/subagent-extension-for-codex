import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { test } from "vitest";

test("lint requires relative imports to name their source file", (t) => {
  const root = mkdtempSync(join(tmpdir(), "relative-imports-"));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  writeFileSync(join(root, "view.tsx"), "export type View = string;");
  writeFileSync(join(root, "icon.svg"), "<svg/>");

  writeFileSync(
    join(root, "entry.ts"),
    [
      'import "./view.tsx";',
      'import "./icon.svg?raw";',
      'import "package/view.js";',
      'export * from "./view";',
      'export const view = import("./view.js");',
      'export type View = import("./view.ts").View;',
      "export const loadView = () => import(`./view.js`);",
      "export const loadNamed = (name: string) => import(`./${name}.tsx`);",
    ].join("\n"),
  );

  const { status, stdout } = spawnSync(
    process.execPath,
    [
      join(repo, "node_modules/oxlint/bin/oxlint"),
      "-c",
      join(repo, ".oxlintrc.json"),
      "--format",
      "json",
      "entry.ts",
    ],
    { cwd: root, encoding: "utf8" },
  );

  const { diagnostics } = JSON.parse(stdout) as {
    diagnostics: { code: string; labels: { span: { line: number } }[] }[];
  };

  const lines = diagnostics
    .filter(({ code }) => code === "project(relative-imports)")
    .map(({ labels }) => labels[0]?.span.line);

  assert.equal(status, 1);
  assert.deepEqual(lines.sort(), [4, 5, 6, 7]);
});
