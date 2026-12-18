import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

// Existing installs of the plugin's previous ID fail to refresh without its entry.
const previous = "subagent-extension-for-codex";

// Users install whatever main's marketplace lists, so each entry must name its
// package at an exact version, which may be a prerelease. The renamed plugin is
// missing until its first release.
test("main's marketplace installs each plugin from npm at an exact version", async () => {
  const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));

  const packages = {
    [previous]: previous,
    [(await read("plugins/codex/plugin.json")).name]: (
      await read("plugins/codex/package.json")
    ).name,
  };

  const { plugins } = await read(".agents/plugins/marketplace.json");

  for (const { name, source } of plugins) {
    expect(source).toEqual({
      source: "npm",
      package: packages[name],
      version: expect.stringMatching(/^\d+\.\d+\.\d+(-[\w.-]+)?$/),
    });
  }

  expect(plugins.map(({ name }: { name: string }) => name)).toContain(previous);
});
