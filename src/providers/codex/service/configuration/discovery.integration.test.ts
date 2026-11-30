import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished } from "vitest";

import { CodexDiscovery, launchSettings } from "./discovery.ts";

it("isolates discovery failures and refreshes the installed CLI and paginated catalog", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-discovery-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const fake = fileURLToPath(
    new URL(
      "../../../../../tests/support/codex-app-server.mjs",
      import.meta.url,
    ),
  );

  await symlink(fake, join(root, "codex"));

  const env = {
    PATH: [root, dirname(process.execPath)].join(delimiter),
    HOME: root,
    OPENAI_API_KEY: "fixture",
    CODEX_HOME: "parent-home",
  };

  const launch = launchSettings(fake, env);
  expect(launch.home).toBe(join(root, ".codex"));
  expect(launch.env).toEqual({ PATH: env.PATH, HOME: root });

  const discovery = new CodexDiscovery(root, env, "darwin", "arm64");

  expect(
    (await new CodexDiscovery(root, env, "win32", "arm64").read()).readiness
      .ready,
  ).toBe(false);

  const mode = join(root, "discovery-mode");

  for (const [value, message] of [
    ["old", "too old. Install 0.172.0 or later"],
    ["prerelease", "too old. Install 0.172.0 or later"],
    ["unreadable", "Could not read the Codex CLI version"],
    ["unsupported", "required app-server protocol"],
    ["signed-out", "codex login"],
    ["offline", "connection"],
    ["incompatible", "required app-server protocol"],
    ["timeout", "timed out"],
  ] as const) {
    await writeFile(mode, value);
    const result = await discovery.about(true);
    expect(result.readiness.ready).toBe(false);
    expect(result.readiness.message).toContain(message);
    expect(result.readiness.details.minimum_version).toBe("0.172.0");
    expect(result.upgrade?.note).toContain("0.172.0 or later");

    if (value === "old") {
      expect(result.upgrade?.installation).toBe("Unknown");

      expect(result.readiness.details).toMatchObject({
        version: "0.99.0",
        problem: "too_old",
      });
    }

    if (value === "incompatible" || value === "unsupported") {
      expect(result.readiness.details.version).toBe("0.180.0");
      expect(result.readiness.message).toContain("Install Codex CLI 0.172.0");
    }
  }

  await writeFile(mode, "ready");
  const result = await discovery.read(true);

  expect(result.readiness).toMatchObject({
    ready: true,
    details: { version: "0.172.0", minimum_version: "0.172.0" },
  });

  expect(result.readiness.credential_expires_at).toBeUndefined();

  expect(result.models.map((m) => m.value)).toEqual([
    "default",
    "first",
    "second",
  ]);

  expect(result.models[0]?.supportedEffortLevels).toEqual(["low"]);

  await writeFile(mode, "newer");

  expect((await discovery.read(true)).readiness).toMatchObject({
    ready: true,
    details: { version: "0.180.0+build.2", minimum_version: "0.172.0" },
  });

  await writeFile(mode, "managed");
  const { policy } = await discovery.read(true);

  expect(policy?.notes).toContainEqual({
    label: "Required features",
    detail: "code_mode_host",
  });

  expect(
    policy?.notes.some(({ label }) => label === "Worker availability"),
  ).toBe(false);
}, 25_000);
