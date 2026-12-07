import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import { AppServerClient } from "../runtime/app-server-client.ts";
import { CodexDiscovery } from "./discovery.ts";
import { CodexCli } from "./executable.ts";
import { launchSettings } from "./launch-settings.ts";

const fake = fileURLToPath(
  new URL("../../../../../tests/support/codex-app-server.mjs", import.meta.url),
);

it("isolates discovery failures and refreshes the installed CLI and paginated catalog", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-discovery-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));

  await symlink(fake, join(root, "codex"));

  const env = {
    PATH: [root, dirname(process.execPath)].join(delimiter),
    HOME: root,
    OPENAI_API_KEY: "fixture",
    CODEX_HOME: "parent-home",
  };

  const launch = launchSettings(fake, {
    ...env,
    PORT: "1",
    SUBAGENT_PLATFORM_TOKEN: "private",
    SUBAGENT_EXTENSION_FOR_CODEX_DATA: "private",
  });

  expect(launch.env).toEqual(env);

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

  await signedOut.withConfigClient(async (client) => {
    expect(client.home).toBe(join(await realpath(root), "parent-home"));

    await expect(client.request("config/read", {})).resolves.toMatchObject({
      layers: [],
    });
  });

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

  const beforeFailedLaunch = await readdir(root);

  for (const [value, message] of [
    ["incompatible", "required app-server protocol. Install Codex CLI 0.172.0"],
    ["server launch failed", "Codex exited before its app server started"],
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

    expect(cached.readiness.ready).toBe(value === "server launch failed");
    elapsed.mockRestore();
  }

  expect((await readdir(root)).sort()).toEqual(beforeFailedLaunch.sort());
  expect(await calls()).not.toContain("model/list");
  const [models] = await Promise.all([discovery.models(), discovery.models()]);

  const modelCalls = async () =>
    (await calls()).split("\n").filter((method) => method === "model/list")
      .length;

  expect(await modelCalls()).toBe(2);

  expect(models.map((m) => [m.value, m.resolvedModel, m.displayName])).toEqual([
    ["default", "first", "Default"],
    ["first", "first", "6.2 Sol"],
    ["second", "second", "Fixture"],
  ]);

  expect(models[0]?.supportedEffortLevels).toEqual(["low", "high"]);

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

  const project = join(root, "other-project");
  await mkdir(project);
  await writeFile(mode, "partial catalog");

  expect(
    (await discovery.models(false, project)).map((choice) => [
      choice.value,
      choice.resolvedEffort,
    ]),
  ).toEqual([
    ["default", "high"],
    ["first", "high"],
  ]);

  await writeFile(mode, "managed");
  const { readiness, policy } = await discovery.read({ refresh: true });

  expect(readiness).toMatchObject({
    ready: true,
    details: { version: "0.180.0+build.2", minimum_version: "0.172.0" },
  });

  expect((await discovery.models(false, project))[0]?.resolvedEffort).toBe(
    "low",
  );

  expect(policy?.notes).toContainEqual({
    label: "Required features",
    detail: "code_mode_host, multi_agent_v2",
  });

  expect(
    policy?.notes.some(({ label }) => label === "Worker availability"),
  ).toBe(false);
}, 25_000);

it("exposes quota only for the current ChatGPT workspace and ignores a late account response", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-quota-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));

  await symlink(process.execPath, join(root, "node"));

  const discovery = new CodexDiscovery(root, {
    HOME: root,
    PATH: root,
    CODEX_HOME: "codex-home",
  });

  const reader = discovery.planUsage;
  const mode = join(root, "discovery-mode");
  const now = Date.now;
  let offset = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now() + offset);

  const select = async (value: string) => {
    await writeFile(mode, value);
    offset += 10_000;
  };

  await reader.refreshNow();
  expect(reader.current()).toBeNull();

  await select("old");
  await symlink(fake, join(root, "codex"));
  await reader.refreshNow();
  expect(reader.current()).toBeNull();
  await select("ready");
  await discovery.about(true);
  await reader.refreshNow();
  expect(reader.current()?.windows[0]?.utilization).toBe(0.42);

  // A relative home in another workspace can hold another account.
  const project = join(root, "project");
  await mkdir(project);
  await select("other workspace");
  await discovery.read({ refresh: true }, project);
  expect(reader.current()?.windows[0]?.utilization).toBe(0.42);

  // Hold the older account reply while a readiness check observes the switch.
  await select("ready");
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const request = AppServerClient.prototype.request;

  let heldAlready = false;

  const rpc = vi
    .spyOn(AppServerClient.prototype, "request")
    .mockImplementation(async function (this: AppServerClient, method, params) {
      const result = await request.call(this, method, params);

      if (method === "account/read" && !heldAlready) {
        heldAlready = true;
        held.resolve();
        await release.promise;
      }

      return result;
    });

  const pending = reader.refreshNow();

  try {
    await held.promise;
    await select("other workspace");
    await discovery.read({ refresh: true });
    expect(reader.current()).toEqual({ provider: "codex", windows: [] });
  } finally {
    release.resolve();
    await pending;
  }

  expect(reader.current()).toEqual({ provider: "codex", windows: [] });

  for (const state of ["api-key", "signed-out"]) {
    await select(state);
    rpc.mockClear();
    await reader.refreshNow();
    expect(reader.current()).toBeNull();

    expect(
      rpc.mock.calls.some(([method]) => method === "account/rateLimits/read"),
    ).toBe(false);
  }
});

it("detects replacement of the npm platform binary behind an unchanged launcher", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-npm-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const cli = new CodexCli({ PATH: root }, "darwin", "x64");
  expect((await cli.status({})).message).toContain("Install Codex");
  const packages = join(root, "node_modules/@openai");
  const wrapper = join(packages, "codex/bin/codex.js");
  const dependency = join(packages, "codex-darwin-x64");
  const binary = join(dependency, "vendor/x86_64-apple-darwin/bin/codex");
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
  const nextBinary = join(nextPackage, "vendor/x86_64-apple-darwin/bin/codex");
  await mkdir(dirname(nextBinary), { recursive: true });
  await writeFile(join(nextPackage, "package.json"), "{}");
  await writeFile(nextBinary, program, { mode: 0o755 });
  await writeFile(output, "codex-cli 0.180.0");
  await symlink(nextPackage, dependency + ".new");
  await rename(dependency + ".new", dependency);
  expect((await cli.status({})).details.version).toBe("0.180.0");
  expect(await readFile(calls, "utf8")).toBe("probe\nprobe\nprobe\nprobe\n");
});
