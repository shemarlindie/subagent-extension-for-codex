import { readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, vi } from "vitest";

import {
  setup,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { codexRegistration } from "../registration.ts";
import { AppServerClient } from "../runtime/app-server-client.ts";
import { CodexCli } from "./executable.ts";

async function setupCodex() {
  const { c, dir, repo, store } = await setup();

  const fake = fileURLToPath(
    new URL(
      "../../../../../tests/support/codex-app-server.mjs",
      import.meta.url,
    ),
  );

  await symlink(fake, join(dir, "codex"));
  vi.stubEnv("PATH", dir + delimiter + process.env.PATH);
  vi.stubEnv("HOME", dir);
  const mode = join(dir, "discovery-mode");
  // Use the supported worker platform with the protocol fixture on every CI host.
  const cli = new CodexCli(process.env, "darwin", "arm64");
  const check = cli.status.bind(cli);
  vi.spyOn(CodexCli.prototype, "status").mockImplementation(check);
  const provider = codexRegistration.create(store, dir);
  c.providers.set("codex", provider);

  async function completed(id: string) {
    await until(() =>
      ["completed", "failed"].includes(store.get(id, "alice").status),
    );

    const task = store.get(id, "alice");
    expect(task.status, task.error ?? task.error_code).toBe("completed");

    return task;
  }

  return { c, repo, provider, mode, completed };
}

it("runs an explicit model after readiness expires during a catalog outage", async () => {
  const { c, repo, provider, mode, completed } = await setupCodex();
  await writeFile(mode, "catalog outage");
  expect((await provider.readiness()).ready).toBe(true);
  const now = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => now() + 31_000);

  const input = {
    provider: "codex",
    repository: repo,
    workspace_strategy: "current_repo",
    description: "Reply OK",
    model: "first",
  };

  const task = await c.start("alice", input);

  await completed(task.id);
  const calls = await readFile(mode + ".calls", "utf8");
  expect(calls).not.toContain("model/list");
  // A new task can recover immediately after a cached sign-in failure.
  await writeFile(mode, "signed-out");
  expect((await provider.readiness({ refresh: true })).ready).toBe(false);
  await writeFile(mode, "ready");

  const inherited = await c.start("alice", { ...input, model: "default" });

  expect((await completed(inherited.id)).provider_options).toMatchObject({
    codex: { effective: { model: "first" } },
  });
});

it("uses the task's saved researcher instructions across resume and reconnect", async () => {
  // Native processes report a physical cwd, including for the generated worktree.
  vi.stubEnv("TMPDIR", await realpath(tmpdir()));
  const { c, repo, completed } = await setupCodex();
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
    provider: "codex",
    model: "first",
    repository: repo,
    workspace_strategy: "worktree",
    worker_profile: "researcher",
    description: "Inspect the project",
  };

  const original = "Sign replies with the word Juniper.";
  const edited = "Sign replies with the word Cedar.";
  setInstructions(original);
  const first = await completed((await c.start("alice", input)).id);
  const prompt = paramsFor("thread/start")[0]?.developerInstructions;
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
  const resumed = await completed(first.id);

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
