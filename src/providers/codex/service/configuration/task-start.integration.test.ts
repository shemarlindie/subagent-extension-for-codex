import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, it, vi } from "vitest";

import { AppServerClient } from "../runtime/app-server-client.ts";
import { finished, setupCodex } from "./task-start-test-harness.ts";

it("preserves the session and unsent input when a new worker opens another home", async () => {
  const { c, store, provider, input, dir } = await setupCodex();
  const first = await finished(store, (await c.start("alice", input)).id);
  expect(first.status, first.error).toBe("completed");
  const home = await realpath(input.repository);
  vi.stubEnv("CODEX_HOME", home);

  const requests = vi.spyOn(AppServerClient.prototype, "request");
  await c.send("alice", first.id, "Resume this review", "user");
  const held = await finished(store, first.id, 2);

  expect(held).toMatchObject({
    status: "failed",
    retry_pending: true,
    session_id: first.session_id,
    session_state_ref: first.session_state_ref,
  });

  expect(await provider.sessionDeletionStatus(held)).toMatchObject({
    available: false,
    message: expect.stringContaining(await realpath(join(dir, ".codex"))),
  });

  expect(requests.mock.calls.map(([name]) => name)).not.toContain(
    "thread/resume",
  );

  vi.stubEnv("CODEX_HOME", undefined);
  c.resumeQueue("alice", first.id);
  const resumed = await finished(store, first.id, 3);

  expect(resumed).toMatchObject({
    status: "completed",
    session_id: first.session_id,
  });

  const turn = requests.mock.calls.find(([method]) => method === "turn/start");
  expect(JSON.stringify(turn)).toContain("Resume this review");
});

it("assigns a new worktree chat to the Desktop project rooted at its repository", async () => {
  const { c, store, dir, input } = await setupCodex();
  const repository = await realpath(input.repository);

  await writeFile(
    join(dir, "projects.json"),
    JSON.stringify([
      { id: "other", roots: [{ path: dir }] },
      { id: "repository", roots: [{ path: repository }] },
    ]),
  );

  const requests = vi.spyOn(AppServerClient.prototype, "request");

  const task = await finished(
    store,
    (await c.start("alice", { ...input, workspace_strategy: "worktree" })).id,
  );

  expect(task.status, task.error).toBe("completed");
  assert.ok(task.workspace);
  const start = requests.mock.calls.find(([name]) => name === "thread/start");

  expect(start?.[1]).toMatchObject({
    projectId: "repository",
    cwd: await realpath(task.workspace),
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

it("uses the task's saved researcher instructions across resume", async () => {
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
    provider_options: { codex: { permission_profile: "ask" } },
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
  // The workspace profile writes only the task's visual staging folder.
  const staging = [c.visuals.folders(first.id).staging];
  expect(start?.permissions).toBe(":workspace");
  expect(start?.approvalPolicy).toBe("never");
  expect(start?.runtimeWorkspaceRoots).toEqual(staging);

  expect(start?.config).not.toHaveProperty("shell_environment_policy");
  const prompt = start?.developerInstructions;
  expect(prompt).toContain("independent researcher");
  expect(prompt).toContain(first.workspace);
  expect(prompt).toContain("Never modify the primary checkout");
  expect(prompt).toMatch(/attach[^.]*read-only/);
  expect(prompt).toContain("request_user_input");
  expect(prompt).toContain("subx_update_plan");
  expect(String(prompt).split(original)).toEqual([expect.any(String), ""]);

  setInstructions(edited);
  // A fresh server resumes the thread with the saved instructions.
  await c.send("alice", first.id, "Continue", "user");
  const resumed = await completed(first.id, 2);

  for (const task of [first, resumed]) {
    expect(task.provider_options).toMatchObject({
      codex: {
        permission_profile: "ask",
        effective: { permission_profile: "read-only" },
      },
    });
  }

  expect(paramsFor("thread/resume")).toEqual([
    expect.objectContaining({
      threadId: first.session_id,
      permissions: ":workspace",
      runtimeWorkspaceRoots: staging,
      developerInstructions: prompt,
    }),
  ]);

  await completed((await c.start("alice", input)).id);
  const nextPrompt = paramsFor("thread/start")[1]?.developerInstructions;
  expect(nextPrompt).toContain(edited);
  expect(nextPrompt).not.toContain(original);
  const turns = JSON.stringify(paramsFor("turn/start"));
  expect(turns).not.toContain(original);
  expect(turns).not.toContain(edited);
});
