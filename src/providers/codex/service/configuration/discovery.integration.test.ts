import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import * as linuxView from "../runtime/linux-task-view.ts";
import { CodexDiscovery } from "./discovery.ts";
import { CodexCli } from "./executable.ts";
import { launchSettings } from "./launch-settings.ts";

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

  await writeFile(mode, "old");
  const old = await discovery.about(true);

  expect(old.readiness).toMatchObject({
    ready: false,
    message: expect.stringContaining("too old. Install 0.172.0 or later"),
    details: {
      version: "0.99.0",
      minimum_version: "0.172.0",
      problem: "too_old",
    },
  });

  await expect(discovery.withConfigClient(async () => true)).rejects.toThrow(
    "too old",
  );

  expect(old.upgrade).toMatchObject({
    installation: "Unknown",
    note: expect.stringContaining("0.172.0 or later"),
  });

  const calls = () => readFile(mode + ".calls", "utf8");
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600_000);
  await discovery.read({ retryFailed: true });
  expect(await calls()).toBe("--version\n");
  clock.mockRestore();

  await writeFile(mode, "signed-out");
  const signedOut = new CodexDiscovery(root, env, "darwin", "arm64");

  await expect(
    signedOut.withConfigClient((client) => client.request("config/read", {})),
  ).resolves.toMatchObject({ layers: [] });

  expect(await calls()).not.toContain("account/read");

  for (const [value, message] of [
    ["prerelease", "too old"],
    ["unreadable", "Check codex --version"],
    ["unsupported", "required app-server protocol"],
    ["signed-out", "codex login"],
    ["offline", "connection"],
    ["timeout", "timed out"],
  ] as const) {
    await writeFile(mode, value);
    const { readiness } = await discovery.read({ refresh: true });
    expect(readiness.ready).toBe(false);
    expect(readiness.message).toContain(message);
  }

  const failedCalls = await calls();
  const now = Date.now();
  const later = vi.spyOn(Date, "now").mockReturnValue(now);
  await writeFile(mode, "ready");
  expect((await discovery.read()).readiness.ready).toBe(false);
  expect(await calls()).toBe(failedCalls);
  later.mockReturnValue(now + 30_000);
  const result = await discovery.read();
  later.mockRestore();

  expect(result.readiness).toMatchObject({
    ready: true,
    details: { version: "0.172.0", minimum_version: "0.172.0" },
  });

  expect(result.readiness.credential_expires_at).toBeUndefined();

  for (const [value, message] of [
    ["incompatible", "required app-server protocol. Install Codex CLI 0.172.0"],
    ["server launch failed", "Settings > About > Recheck version"],
  ] as const) {
    await writeFile(mode, value);

    expect(
      (await discovery.read({ refresh: true })).readiness.message,
    ).toContain(message);

    await writeFile(mode, "ready");
    const elapsed = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);

    const cached = await discovery.read({
      retryFailed: value === "incompatible",
    });

    expect(cached.readiness.ready).toBe(false);
    elapsed.mockRestore();
  }

  expect((await discovery.read({ retryFailed: true })).readiness.ready).toBe(
    true,
  );

  expect(await calls()).not.toContain("model/list");
  const [models] = await Promise.all([discovery.models(), discovery.models()]);

  const modelCalls = async () =>
    (await calls()).split("\n").filter((method) => method === "model/list")
      .length;

  expect(await modelCalls()).toBe(2);
  expect(models.map((m) => m.value)).toEqual(["default", "first", "second"]);

  expect(models[0]?.supportedEffortLevels).toEqual(["low"]);

  await writeFile(mode, "partial catalog");
  expect(await discovery.models()).toEqual(models);
  const partial = await discovery.models(true);
  expect(partial.map((choice) => choice.value)).toEqual(["default", "first"]);
  const time = Date.now();
  const expiry = vi.spyOn(Date, "now").mockReturnValue(time + 299_000);
  await writeFile(mode, "catalog outage");
  expect(await discovery.models()).toEqual(partial);
  expiry.mockReturnValue(time + 300_001);
  await expect(discovery.models()).rejects.toThrow(/connection/);
  await writeFile(mode, "ready");
  await expect(discovery.models()).rejects.toThrow(/connection/);
  expect(await modelCalls()).toBe(5);
  expect(await discovery.models(true)).toEqual(models);
  expiry.mockRestore();

  await writeFile(mode, "managed");
  const { readiness, policy } = await discovery.read({ refresh: true });

  expect(readiness).toMatchObject({
    ready: true,
    details: { version: "0.180.0+build.2", minimum_version: "0.172.0" },
  });

  expect(policy?.notes).toContainEqual({
    label: "Required features",
    detail: "code_mode_host, multi_agent_v2",
  });

  expect(
    policy?.notes.some(({ label }) => label === "Worker availability"),
  ).toBe(false);

  const check = vi
    .spyOn(linuxView, "checkLinuxTaskView")
    .mockRejectedValueOnce(new Error("bubblewrap is unavailable"))
    .mockResolvedValue(undefined);

  const linux = new CodexDiscovery(root, env, "linux", "arm64");

  expect((await linux.read()).readiness).toMatchObject({
    ready: false,
    message: "bubblewrap is unavailable",
  });

  expect((await linux.read({ refresh: true })).readiness.ready).toBe(true);
  expect(check).toHaveBeenCalledTimes(2);
}, 25_000);

it("detects replacement of the npm platform binary behind an unchanged launcher", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-npm-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const cli = new CodexCli({ PATH: root }, "darwin", "arm64");
  expect((await cli.status({})).message).toContain("Install Codex");
  const packages = join(root, "node_modules/@openai");
  const wrapper = join(packages, "codex/bin/codex.js");
  const dependency = join(packages, "codex-darwin-arm64");
  const binary = join(dependency, "vendor/aarch64-apple-darwin/bin/codex");
  await mkdir(dirname(wrapper), { recursive: true });
  const firstPackage = join(root, "package-one");
  await mkdir(firstPackage);
  await symlink(firstPackage, dependency);
  await mkdir(dirname(binary), { recursive: true });
  await writeFile(join(dependency, "package.json"), "{}");

  await writeFile(wrapper, `#!/bin/sh\nexec "${binary}" "$@"\n`, {
    mode: 0o755,
  });

  await symlink(wrapper, join(root, "codex"));
  const output = join(root, "version");
  const calls = join(root, "calls");
  const program = `#!/bin/sh\necho probe >> "${calls}"\n/bin/cat "${output}"\n`;
  await writeFile(binary, program, { mode: 0o755 });
  expect((await cli.status({ retryFailed: true })).ready).toBe(false);
  await writeFile(output, "codex-cli 0.172.0");
  expect((await cli.status({})).ready).toBe(false);
  expect((await cli.status({ retryFailed: true })).ready).toBe(true);
  await writeFile(output, "codex-cli 0.100.0");
  expect((await cli.status({ retryFailed: true })).ready).toBe(true);
  await writeFile(binary + ".new", program, { mode: 0o755 });
  await rename(binary + ".new", binary);
  expect((await cli.status({})).details.problem).toBe("too_old");
  // A linked installation can repoint the platform package and keep the old files.
  const nextPackage = join(root, "package-two");
  const nextBinary = join(nextPackage, "vendor/aarch64-apple-darwin/bin/codex");
  await mkdir(dirname(nextBinary), { recursive: true });
  await writeFile(join(nextPackage, "package.json"), "{}");
  await writeFile(nextBinary, program, { mode: 0o755 });
  await writeFile(output, "codex-cli 0.180.0");
  await symlink(nextPackage, dependency + ".new");
  await rename(dependency + ".new", dependency);
  expect((await cli.status({})).details.version).toBe("0.180.0");
  expect(await readFile(calls, "utf8")).toBe("probe\nprobe\nprobe\nprobe\n");
});
