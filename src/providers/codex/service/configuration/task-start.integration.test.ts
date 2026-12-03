import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  realpath,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { expect, it, vi } from "vitest";

import { AppServerClient } from "../runtime/app-server-client.ts";
import { finished, setupCodex } from "./task-start-test-harness.ts";

it("grants the sandbox the npm runtime containing the native worker and shell helpers", async () => {
  const { c, store, dir, input } = await setupCodex();
  const command = join(dir, "codex");
  const fixture = await realpath(command);
  const packages = join(dir, "node_modules/@openai");
  const launcher = join(packages, "codex/bin/codex.js");
  const { platform, arch } = process;
  const cpu = arch === "x64" ? "x86_64" : "aarch64";

  const target =
    platform === "darwin" ? `${cpu}-apple-darwin` : `${cpu}-unknown-linux-musl`;

  const dependency = join(packages, `codex-${platform}-${arch}`);
  const runtime = join(dependency, "vendor", target);
  const binary = join(runtime, "bin/codex");
  const rg = join(runtime, "codex-path/rg");
  await mkdir(dirname(launcher), { recursive: true });
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(dirname(rg));
  await writeFile(rg, "");
  await writeFile(join(dependency, "package.json"), "{}");

  await writeFile(launcher, `#!/bin/sh\nexec "${binary}" "$@"\n`, {
    mode: 0o755,
  });

  await writeFile(binary, `#!/bin/sh\nexec "${fixture}" "$@"\n`, {
    mode: 0o755,
  });

  await unlink(command);
  await symlink(launcher, command);
  const requests = vi.spyOn(AppServerClient.prototype, "request");
  const task = await finished(store, (await c.start("alice", input)).id);
  expect(task.status, task.error).toBe("completed");

  const params = requests.mock.calls.find(
    ([name]) => name === "thread/start",
  )?.[1];

  expect(params?.config).toMatchObject({
    permissions: {
      [String(params?.permissions)]: {
        filesystem: {
          [await realpath(dirname(binary))]: "read",
          [await realpath(rg)]: "read",
          [process.platform === "linux"
            ? join(await realpath(dir), "codex-workers")
            : await realpath(dir)]: "deny",
        },
      },
    },
  });
});

it("runs an explicit model after readiness expires during a catalog outage", async () => {
  const { c, store, provider, mode, input } = await setupCodex();
  await writeFile(mode, "catalog outage");
  expect((await provider.readiness()).ready).toBe(true);
  const now = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => now() + 31_000);

  const task = await c.start("alice", input);

  expect(await finished(store, task.id)).toMatchObject({ status: "completed" });
  const calls = await readFile(mode + ".calls", "utf8");
  expect(calls).not.toContain("model/list");
  // A new task can recover immediately after a cached sign-in failure.
  await writeFile(mode, "signed-out");
  expect((await provider.readiness({ refresh: true })).ready).toBe(false);
  await writeFile(mode, "ready");

  const inherited = await c.start("alice", { ...input, model: "default" });

  expect(await finished(store, inherited.id)).toMatchObject({
    status: "completed",
    provider_options: { codex: { effective: { model: "first" } } },
  });
});

it("uses the task's saved researcher instructions across resume and reconnect", async () => {
  const { c, store, input: defaults } = await setupCodex();
  const requests = vi.spyOn(AppServerClient.prototype, "request");

  const paramsFor = (method: string) =>
    requests.mock.calls
      .filter(([name]) => name === method)
      .map(([, params]) => params);

  const setInstructions = (instructions: string) =>
    c.settings.update("alice", {
      set: { profiles: { researcher: { instructions } } },
    });

  const input = {
    ...defaults,
    workspace_strategy: "worktree",
    worker_profile: "researcher",
    description: "Inspect the project",
  };

  async function completed(id: string, turn = 1) {
    const task = await finished(store, id, turn);
    expect(task.status, task.error ?? task.error_code).toBe("completed");

    return task;
  }

  const original = "Sign replies with the word Juniper.";
  const edited = "Sign replies with the word Cedar.";
  setInstructions(original);
  const first = await completed((await c.start("alice", input)).id);
  const start = paramsFor("thread/start")[0];
  assert.ok(first.workspace);
  expect(start?.cwd).toBe(await realpath(first.workspace));
  const prompt = start?.developerInstructions;
  expect(prompt).toContain("independent researcher");
  expect(prompt).toContain(first.workspace);
  expect(prompt).toContain("Never modify the primary checkout");
  expect(prompt).toMatch(/attachments[^.]*read-only/);
  expect(prompt).toContain("request_user_input");
  expect(prompt).toContain("subx_update_plan");
  expect(String(prompt).split(original)).toEqual([expect.any(String), ""]);

  setInstructions(edited);
  // A fresh server resumes the thread, then the fixture drops its socket during the turn.
  await c.send("alice", first.id, "drop reply", "user");
  const resumed = await completed(first.id, 2);

  for (const task of [first, resumed]) {
    expect(task.provider_options).toMatchObject({
      codex: { effective: { permission_profile: "read-only" } },
    });
  }

  expect(paramsFor("thread/resume")).toEqual([
    expect.objectContaining({
      threadId: first.session_id,
      developerInstructions: prompt,
    }),
    { threadId: first.session_id, excludeTurns: true },
  ]);

  await completed((await c.start("alice", input)).id);
  const nextPrompt = paramsFor("thread/start")[1]?.developerInstructions;
  expect(nextPrompt).toContain(edited);
  expect(nextPrompt).not.toContain(original);
  const turns = JSON.stringify(paramsFor("turn/start"));
  expect(turns).not.toContain(original);
  expect(turns).not.toContain(edited);
});
