import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test, vi } from "vitest";

import { ExecutionLost } from "../../providers/run-error.ts";
import type { RunContext } from "../../providers/types.ts";
import { Store } from "../storage/store.ts";
import {
  durableProvider,
  eventData,
  input,
  setup,
  until,
} from "./control-test-harness.ts";
import { Control } from "./control.ts";
import { setTasksArchived } from "./task-archive.ts";
import { removeTaskWorktree } from "./task-worktree.ts";

test.each(["empty", "interrupt and send"])(
  "a crashed execution survives restart with a hold for %s",
  async (mode) => {
    const worker = Object.assign(durableProvider(), {
      setSessionArchived: vi.fn(),
    });

    worker.taskPolicy.validateSession = async () => {};
    const run = vi.spyOn(worker, "run").mockResolvedValue({ reply: "done" });
    const started = Promise.withResolvers<void>();
    const crash = Promise.withResolvers<void>();

    run.mockImplementationOnce(async (ctx: RunContext) => {
      ctx.execution?.save({ native: "owner" });
      ctx.session("native", "saved");

      ctx.signal.addEventListener("abort", () => crash.resolve(), {
        once: true,
      });

      started.resolve();
      await crash.promise;

      if (mode === "empty") {
        ctx.execution?.publishRoot(
          { reply: "Verified terminal reply" },
          Date.now(),
        );
      }

      throw new ExecutionLost("Process exited");
    });

    const { c, repo, store, db } = await setup(worker);

    const t = await c.start("alice", {
      ...input(repo),
      workspace_strategy: mode === "empty" ? "current_repo" : "worktree",
    });

    await started.promise;

    if (mode === "empty") {
      crash.resolve();
    } else {
      await c.send("alice", t.id, "waiting", "user", { delivery: "interrupt" });
    }

    await until(() => !c.active.has(t.id));
    const failed = store.get(t.id, "alice");
    assert.equal(failed.status, "failed");

    assert.deepEqual(
      eventData(store, t.id, "agent.reply").map((e) => e.text),
      mode === "empty" ? ["Verified terminal reply"] : [],
    );

    assert.equal(failed.error_code, "execution_lost");
    assert.match(failed.error ?? "", /A command may still be running/);
    assert.equal(failed.queue_paused, true);
    assert.ok(failed.retry_pending);
    assert.equal(failed.queue.length, mode === "empty" ? 0 : 1);
    assert.equal(eventData(store, t.id, "task.turn_ended").length, 1);
    await c.close();
    const resumed = new Control(new Store(db), c.workspaces, c.providers);

    try {
      await resumed.recover();
      await setTasksArchived(resumed, "alice", [t.id], true).cleanup;
      assert.equal(worker.setSessionArchived.mock.calls.length, 0);

      assert.equal(
        resumed.store.get(t.id, "alice").workspace_removed,
        undefined,
      );

      await resumed.send("alice", t.id, "last", "parent");
      assert.equal(run.mock.calls.length, 1);
      // The explicit retry starts the saved queue in order.
      resumed.resumeQueue("alice", t.id);

      await until(
        () => resumed.store.get(t.id, "alice").status === "completed",
      );

      assert.deepEqual(
        resumed.store.messages.list(t.id).map((m) => m.message),
        mode === "empty" ? ["last"] : ["waiting", "last"],
      );
    } finally {
      await resumed.close();
    }
  },
);

test.each(["clean", "newly dirty"])(
  "crash removal confirms a %s worktree and retains its branch",
  async (kind) => {
    const { c, store, repo } = await setup();
    const t = await c.start("alice", input(repo));
    await until(() => store.get(t.id, "alice").status === "completed");
    const failed = store.get(t.id, "alice");
    assert.ok(failed.workspace);

    Object.assign(failed, {
      status: "failed",
      error_code: "execution_lost",
      error:
        "Codex exited unexpectedly. A command may still be running in this worktree.",
      retry_pending: true,
      queue_paused: true,
    });

    store.save(failed);

    const warning = await removeTaskWorktree(c, "alice", t.id, true);
    assert.equal(warning.status, "confirmation_required");
    assert.equal(warning.warning, failed.error);
    assert.ok(existsSync(failed.workspace));

    let changesVersion: string | undefined;

    if (kind === "clean") {
      for (const project of [undefined, failed.repository]) {
        const preview = await c.taskDeletionPreview(
          "alice",
          [t.id],
          false,
          project,
        );

        assert.equal(preview.tasks[0]?.worktreeWarning, failed.error);
      }
    } else {
      const file = join(failed.workspace, "draft.txt");
      await writeFile(file, "late");

      // Even a forced request must acknowledge the crash when the tree is dirty.
      assert.equal(
        (await removeTaskWorktree(c, "alice", t.id, true)).status,
        "confirmation_required",
      );

      const dirty = await removeTaskWorktree(
        c,
        "alice",
        t.id,
        true,
        failed.turn,
      );

      assert.equal(dirty.status, "uncommitted");
      assert.deepEqual(dirty.files, ["draft.txt"]);
      await writeFile(file, "later changes");

      const changed = await removeTaskWorktree(
        c,
        "alice",
        t.id,
        true,
        failed.turn,
        dirty.changes_version,
      );

      assert.equal(changed.status, "uncommitted");
      assert.notEqual(changed.changes_version, dirty.changes_version);
      changesVersion = changed.changes_version;
    }

    const result = await removeTaskWorktree(
      c,
      "alice",
      t.id,
      true,
      failed.turn,
      changesVersion,
    );

    assert.equal(result.status, "removed");
    assert.ok(await c.workspaces.branchExists(failed));
    assert.equal(store.get(t.id, "alice").queue_paused, true);
  },
);

test("a restored task with a foreign execution owner requires explicit cleanup", async () => {
  const worker = durableProvider();
  const { c, repo, store } = await setup(worker, 0);
  const t = await c.start("alice", input(repo));
  t.status = "running";
  t.turn = 1;

  t.execution = {
    owner: "another service",
    turn: 1,
    sent_before: 0,
    deadline: null,
    state: {},
  };

  store.save(t);
  await c.recover();
  await until(() => !store.get(t.id, "alice").worker);
  const saved = store.get(t.id, "alice");
  assert.equal(saved.execution, undefined);
  assert.equal(saved.error_code, "execution_lost");
  assert.equal(saved.retry_pending, true);
  assert.equal(saved.queue_paused, true);
  assert.equal(worker.release.mock.calls.length, 0);

  assert.equal(
    (await removeTaskWorktree(c, "alice", t.id)).status,
    "confirmation_required",
  );
});
