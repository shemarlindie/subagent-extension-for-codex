import { readFile, symlink, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import {
  setup,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { Control } from "../../../../core/service/features/tasks/runtime/control.ts";
import { Store } from "../../../../core/service/features/tasks/storage/store.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import { codexRegistration } from "../registration.ts";
import { CodexCli } from "./executable.ts";

async function setupCodex() {
  const { c, dir, db, repo, store } = await setup();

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

  return { c, repo, store, provider, mode, db, dir };
}

it("runs an explicit model after readiness expires during a catalog outage", async () => {
  const { c, repo, store, provider, mode } = await setupCodex();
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

  await until(() =>
    ["completed", "failed"].includes(store.get(task.id, "alice").status),
  );

  expect(store.get(task.id, "alice")).toMatchObject({ status: "completed" });
  const calls = await readFile(mode + ".calls", "utf8");
  expect(calls).not.toContain("model/list");
  // A new task can recover immediately after a cached sign-in failure.
  await writeFile(mode, "signed-out");
  expect((await provider.readiness({ refresh: true })).ready).toBe(false);
  await writeFile(mode, "ready");

  const inherited = await c.start("alice", { ...input, model: "default" });

  await until(() =>
    ["completed", "failed"].includes(store.get(inherited.id, "alice").status),
  );

  expect(store.get(inherited.id, "alice")).toMatchObject({
    status: "completed",
    provider_options: { codex: { effective: { model: "first" } } },
  });
});

function notices(store: Store, id: string) {
  return store
    .events(id, "alice")
    .filter((event) => event.type === "agent.limited")
    .map((event) => eventPayload(event, "agent.limited"));
}

async function finished(store: Store, id: string, turn = 1) {
  await until(() => {
    const task = store.get(id, "alice");

    return task.turn === turn && ["completed", "failed"].includes(task.status);
  });

  return store.get(id, "alice");
}

it("records a new permission notice only when access falls again across a restart", async () => {
  const { c, store, repo, mode, db, dir } = await setupCodex();
  await writeFile(mode, "managed reconnect");

  const task = await c.start("alice", {
    provider: "codex",
    repository: repo,
    description: "Inspect the workspace",
    model: "first",
  });

  const limited = {
    setting: "permission_profile",
    requested: "ask",
    effective: "read-only",
    reason: expect.stringMatching(
      /Read only.*Managed policy.*Ask for approval/,
    ),
  };

  expect(await finished(store, task.id)).toMatchObject({
    status: "completed",
    provider_options: {
      codex: {
        permission_profile: "ask",
        effective: { permission_profile: "read-only" },
      },
    },
  });

  expect(notices(store, task.id)).toEqual([limited]);

  expect(await readFile(mode + ".calls", "utf8")).toContain(
    "thread/loaded/list\nthread/resume",
  );

  await c.close();

  const reopened = new Store(db);
  const provider = codexRegistration.create(reopened, dir);

  const restarted = new Control(
    reopened,
    c.workspaces,
    new Map([[provider.id, provider]]),
  );

  onTestFinished(() => restarted.close());

  for (const [turn, policy, effective, count] of [
    [2, "managed", "read-only", 1],
    [3, "ready", "ask", 1],
    [4, "managed", "read-only", 2],
  ] as const) {
    await writeFile(mode, policy);

    // The second turn loses its socket and unloads its managed thread before reconnect.
    await restarted.send(
      "alice",
      task.id,
      turn === 2 ? "unloaded" : "Continue",
      "user",
    );

    expect(await finished(reopened, task.id, turn)).toMatchObject({
      status: "completed",
      provider_options: {
        codex: {
          permission_profile: "ask",
          effective: { permission_profile: effective },
        },
      },
    });

    expect(notices(reopened, task.id)).toEqual(Array(count).fill(limited));
  }
});

it.each([
  ["implementer", "auto", true],
  ["reviewer", "auto", false],
  ["implementer", "read-only", false],
] as const)(
  "reports a managed fallback for %s with %s only when workspace access changes",
  async (role, profile, reduced) => {
    const { c, store, repo, mode } = await setupCodex();
    await writeFile(mode, "managed");

    c.settings.update("alice", {
      set: { providers: { codex: { permission_profile: profile } } },
    });

    const task = await c.start("alice", {
      provider: "codex",
      repository: repo,
      description: "Inspect the workspace",
      worker_profile: role,
      model: "first",
    });

    expect(await finished(store, task.id)).toMatchObject({
      status: "completed",
      provider_options: {
        codex: {
          permission_profile: profile,
          effective: { permission_profile: "read-only" },
        },
      },
    });

    expect(notices(store, task.id)).toEqual(
      reduced
        ? [
            {
              setting: "permission_profile",
              requested: "auto",
              effective: "read-only",
              reason: expect.stringMatching(
                /Read only.*Managed policy.*Approve for me/,
              ),
            },
          ]
        : [],
    );
  },
);

it.each([
  [
    "managed",
    "full-access",
    /does not allow the danger-full-access sandbox mode/,
  ],
  ["managed invalid session", "ask", /unexpected session state reference/],
] as const)(
  "keeps rejected %s starts with %s out of effective settings and notices",
  async (mode, profile, error) => {
    const { c, store, repo, mode: modeFile } = await setupCodex();
    await writeFile(modeFile, mode);

    c.settings.update("alice", {
      set: { providers: { codex: { permission_profile: profile } } },
    });

    const task = await c.start("alice", {
      provider: "codex",
      repository: repo,
      description: "Inspect the workspace",
      model: "first",
    });

    const failed = await finished(store, task.id);

    expect(failed).toMatchObject({
      status: "failed",
      error: expect.stringMatching(error),
    });

    expect(failed.provider_options?.codex).not.toHaveProperty("effective");
    expect(notices(store, task.id)).toEqual([]);
  },
);

it("rolls back the verified session and effective profile when the notice cannot be stored", async () => {
  const { c, store, repo, mode } = await setupCodex();
  await writeFile(mode, "managed");

  store.database.client.exec(`
    CREATE TEMP TRIGGER reject_notice BEFORE INSERT ON events
    WHEN NEW.type = 'agent.limited'
    BEGIN SELECT RAISE(ABORT, 'notice write failed'); END
  `);

  const task = await c.start("alice", {
    provider: "codex",
    repository: repo,
    description: "Inspect the workspace",
    model: "first",
  });

  const failed = await finished(store, task.id);

  expect(failed).toMatchObject({
    status: "failed",
    error: expect.stringContaining("notice write failed"),
  });

  expect(failed.session_id).toBeUndefined();
  expect(failed.provider_options?.codex).not.toHaveProperty("effective");
  expect(notices(store, task.id)).toEqual([]);
});
