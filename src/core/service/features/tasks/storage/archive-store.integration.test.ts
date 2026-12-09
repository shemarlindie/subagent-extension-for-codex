import assert from "node:assert/strict";

import { test } from "vitest";

import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { ArchiveStore } from "./archive-store.ts";
import { PinStore } from "./pin-store.ts";
import { Store } from "./store.ts";

function fixture(t: { onTestFinished(fn: () => void): void }) {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());
  const archive = new ArchiveStore(store);

  const save = (id: string, patch: Partial<Task> = {}) => {
    const task: Task = {
      ...startSchema.parse({
        provider: "claude",
        repository: "/repo",
        description: "Review",
      }),
      title: "Review",
      id,
      owner: "alice",
      status: "completed",
      created_at: "now",
      updated_at: "now",
      created_by: "user",
      instructions_sent: 0,
      pending_steers: [],
      queue: [],
      turn: 1,
      runtime_ms: 0,
      ...patch,
    };

    store.save(task);

    return task;
  };

  return { store, archive, save };
}

test("archive times are scoped to the owner and go with a deleted task", (t) => {
  const { store, archive, save } = fixture(t);
  save("mine");
  save("theirs", { owner: "bob" });

  archive.setArchived("alice", ["mine"], true);
  archive.setArchived("bob", ["theirs"], true);
  const listed = () => store.list("alice", { archived: "only" });

  assert.deepEqual(
    listed().map(({ task }) => task.id),
    ["mine"],
  );

  store.database.client
    .prepare("UPDATE task_archive SET archived_at = ? WHERE task_id = ?")
    .run("2000-01-01T00:00:00.000Z", "mine");

  archive.setArchived("alice", ["mine"], true);

  assert.equal(listed()[0]?.archivedAt, "2000-01-01T00:00:00.000Z");

  store.delete("mine", "alice");
  assert.equal(listed().length, 0);
});

test("bulk archive skips running or pending work and keeps pins reorderable", (t) => {
  const { store, archive, save } = fixture(t);
  const pins = new PinStore(store);
  save("done");
  save("running", { status: "running" });

  save("asking", {
    status: "interrupted",
    pending_input: {
      id: "i",
      tool: "AskUserQuestion",
      kind: "question",
      input: {},
    },
  });

  save("queued", {
    status: "interrupted",
    queue: [{ id: "m", message: "Next", from: "user", delivery: "queue" }],
  });

  pins.setPins(
    "alice",
    ["done", "running", "asking", "queued"].map((task_id) => ({
      task_id,
      pinned: true,
    })),
  );

  assert.deepEqual(
    archive.setArchived("alice", ["done", "running", "asking", "queued"], true),
    { task_ids: ["done"], skipped: ["running", "asking", "queued"] },
  );

  pins.setPins("alice", [
    { task_id: "queued", pinned: true, before: "asking" },
  ]);

  assert.deepEqual(
    Object.fromEntries(
      store
        .list("alice", { archived: "exclude" })
        .map(({ task, pinPosition }) => [task.id, pinPosition]),
    ),
    { running: 0, queued: 1, asking: 2 },
  );

  assert.deepEqual(archive.setArchived("alice", ["done", "running"], false), {
    task_ids: ["done", "running"],
    skipped: [],
  });

  assert.throws(() => archive.setArchived("bob", ["done"], true), /not found/);
});
