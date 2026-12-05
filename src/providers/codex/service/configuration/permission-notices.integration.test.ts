import { readFile, writeFile } from "node:fs/promises";

import { expect, it, onTestFinished } from "vitest";

import { Control } from "../../../../core/service/features/tasks/runtime/control.ts";
import { Store } from "../../../../core/service/features/tasks/storage/store.ts";
import { eventPayload } from "../../../../core/shared/events/payload.ts";
import { codexRegistration } from "../registration.ts";
import { finished, setupCodex } from "./task-start-test-harness.ts";

function notices(store: Store, id: string) {
  return store
    .events(id, "alice")
    .filter((event) => event.type === "agent.limited")
    .map((event) => eventPayload(event, "agent.limited"));
}

it("records a new permission notice only when access falls again across a restart", async () => {
  const { c, store, input, mode, db, dir } = await setupCodex();
  await writeFile(mode, "managed reconnect loaded");

  const task = await c.start("alice", input);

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
    [3, "managed reconnect unloaded", "ask", 1],
    [4, "managed", "read-only", 2],
  ] as const) {
    await writeFile(mode, policy);

    await restarted.send("alice", task.id, "Continue", "user");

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
  [
    "implementer",
    "auto",
    "auto",
    [
      {
        setting: "permission_profile",
        requested: "auto",
        effective: "read-only",
        reason: expect.stringMatching(
          /Read only.*Managed policy.*Approve for me/,
        ),
      },
    ],
  ],
  ["reviewer", "auto", "read-only", []],
  ["implementer", "read-only", "read-only", []],
] as const)(
  "reports a managed fallback for %s with %s only when workspace access changes",
  async (role, profile, inherited, expectedNotices) => {
    const { c, store, input, mode } = await setupCodex();
    await writeFile(mode, "managed");

    c.settings.update("alice", {
      set: { providers: { codex: { permission_profile: profile } } },
    });

    const task = await c.start("alice", { ...input, worker_profile: role });

    expect(await finished(store, task.id)).toMatchObject({
      status: "completed",
      provider_options: {
        codex: {
          permission_profile: inherited,
          effective: { permission_profile: "read-only" },
        },
      },
    });

    expect(notices(store, task.id)).toEqual(expectedNotices);
  },
);

it("rejects an invalid session before recording the effective profile or notice", async () => {
  const { c, store, input, mode } = await setupCodex();
  await writeFile(mode, "managed invalid session");
  const task = await c.start("alice", input);
  const failed = await finished(store, task.id);

  expect(failed).toMatchObject({
    status: "failed",
    error: expect.stringContaining("unexpected session state reference"),
  });

  expect(failed.provider_options?.codex).not.toHaveProperty("effective");
  expect(notices(store, task.id)).toEqual([]);
});

it("rolls back the verified session and effective profile when the notice cannot be stored", async () => {
  const { c, store, input, mode } = await setupCodex();
  await writeFile(mode, "managed");

  store.database.client.exec(`
    CREATE TEMP TRIGGER reject_notice BEFORE INSERT ON events
    WHEN NEW.type = 'agent.limited'
    BEGIN SELECT RAISE(ABORT, 'notice write failed'); END
  `);

  const task = await c.start("alice", input);

  const failed = await finished(store, task.id);

  expect(failed).toMatchObject({
    status: "failed",
    error: expect.stringContaining("notice write failed"),
  });

  expect(failed.session_id).toBeUndefined();
  expect(failed.provider_options?.codex).not.toHaveProperty("effective");
  expect(notices(store, task.id)).toEqual([]);
});
