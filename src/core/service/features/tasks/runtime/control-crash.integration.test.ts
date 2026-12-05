import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test, vi } from "vitest";

import { callTool } from "../../../platform/server/tools.ts";
import { ExecutionLost, RunError } from "../../providers/run-error.ts";
import type { RunContext } from "../../providers/types.ts";
import { Store } from "../storage/store.ts";
import {
  eventData,
  input,
  setup,
  TestProvider,
  until,
} from "./control-test-harness.ts";
import { Control } from "./control.ts";
import { setTasksArchived } from "./task-archive.ts";
import { removeTaskWorktree } from "./task-worktree.ts";

test.each(["empty", "interrupt and send"])(
  "a crashed execution survives restart with a hold for %s",
  async (mode) => {
    const worker = Object.assign(new TestProvider(), {
      recover: vi.fn(),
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
      throw new ExecutionLost(
        "Process exited",
        mode === "empty" ? { reply: "Verified terminal reply" } : undefined,
      );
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
  const worker = Object.assign(new TestProvider(), { recover: vi.fn() });
  const { c, repo, store } = await setup(worker, 0);
  const t = await c.start("alice", input(repo));
  t.status = "running";
  t.turn = 1;

  t.execution = {
    owner: "another service",
    turn: 1,
    sent_before: 0,
    deadline: null,
  };

  store.save(t);
  await c.recover();
  const saved = store.get(t.id, "alice");
  assert.equal(saved.execution, undefined);
  assert.equal(saved.error_code, "execution_lost");
  assert.equal(saved.retry_pending, true);
  assert.equal(saved.queue_paused, true);
  assert.equal(worker.recover.mock.calls.length, 0);

  assert.equal(
    (await removeTaskWorktree(c, "alice", t.id)).status,
    "confirmation_required",
  );
});

test("a held turn keeps its queue and workspace through retry, shutdown failure and restart", async () => {
  const shutdown = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();

  const held = new RunError(
    "turn_reconciliation_held",
    "Codex could not identify the turn.",
  );

  const worker = Object.assign(new TestProvider(), {
    recover: vi.fn(async (_ctx: RunContext): Promise<never> => {
      throw held;
    }),
    abandon: vi.fn(
      async (
        _state: Record<string, unknown>,
        pending: boolean,
        requestShutdown: (signal: () => Promise<void>) => Promise<void>,
      ) => {
        if (pending) return;
        await requestShutdown(async () => started.resolve());
        await shutdown.promise;
        throw new Error("Could not confirm shutdown.");
      },
    ),
  });

  const { c, repo, store, db } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");
  const first = eventData(store, task.id, "agent.reply");

  vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    ctx.execution?.save({ native: "owner" });
    throw held;
  });

  await c.send("alice", task.id, "Follow up", "user");
  await until(() => store.get(task.id, "alice").retry_pending === true);
  const turn = store.get(task.id, "alice").turn;
  const args = { task_id: task.id, turn };

  const abandon = (control: Control) =>
    callTool(control, "alice", "app_abandon_held_turn", args, "user");

  await assert.rejects(
    callTool(c, "alice", "app_abandon_held_turn", args, "parent"),
    /user interface/,
  );

  const saved = store.get(task.id, "alice");
  assert.ok(saved.execution);
  const owner = saved.execution.owner;
  saved.execution.owner = "different service";
  store.save(saved);
  await assert.rejects(abandon(c), /owner/);
  assert.equal(worker.abandon.mock.calls.length, 0);
  saved.execution.owner = owner;
  const wrapUp = { recap: "Ready", ask: "Ship it?", blocked: true as const };
  saved.execution.wrap_up = wrapUp;
  store.save(saved);

  const retry = Promise.withResolvers<never>();
  const completedAt = Date.parse(saved.run_started_at ?? "") + 1000;

  worker.recover.mockImplementationOnce((ctx) => {
    ctx.execution?.terminal(completedAt);

    return retry.promise;
  });

  c.resumeQueue("alice", task.id, turn);
  await assert.rejects(abandon(c), /no longer held/);

  retry.reject(
    new ExecutionLost("Cannot confirm shutdown.", {
      reply: "Recovered answer",
      commandOutput: true,
    }),
  );

  await until(() => !c.active.has(task.id));
  assert.ok(store.get(task.id, "alice").execution);

  worker.recover.mockRejectedValueOnce(
    new ExecutionLost("Still awaiting shutdown.", {
      reply: "Recovered answer",
    }),
  );

  c.resumeQueue("alice", task.id, turn);
  await until(() => !c.active.has(task.id));

  worker.abandon.mockImplementationOnce(async (_state, _pending, request) => {
    await request(async () => {
      throw new Error("Signal was refused");
    });
  });

  await assert.rejects(abandon(c), /Signal was refused/);

  assert.equal(
    store.get(task.id, "alice").error_code,
    "turn_reconciliation_held",
  );

  const stopping = abandon(c);
  await started.promise;
  await assert.rejects(abandon(c), /being abandoned/);
  assert.throws(() => c.resumeQueue("alice", task.id, turn), /being abandoned/);
  await c.send("alice", task.id, "Wait for me", "user");
  shutdown.resolve();
  await assert.rejects(stopping, /confirm shutdown/);
  await assert.rejects(c.delete("alice", task.id), /awaiting recovery/);
  // The native session survives the service restart.
  vi.spyOn(worker, "close").mockResolvedValueOnce(undefined);
  await c.close();
  const restart = new Control(new Store(db), c.workspaces, c.providers);

  try {
    await restart.recover();

    assert.throws(
      () => restart.resumeQueue("alice", task.id, turn),
      /being abandoned/,
    );

    await abandon(restart);
    await assert.rejects(abandon(restart), /no longer held/);

    assert.throws(
      () => restart.resumeQueue("alice", task.id, turn),
      /no longer awaiting retry/,
    );

    const ended = restart.store.get(task.id, "alice");
    assert.equal(ended.status, "interrupted");
    assert.equal(ended.execution, undefined);
    assert.equal(ended.session_id, saved.session_id);

    const replies = eventData(restart.store, task.id, "agent.reply");

    assert.deepEqual(
      replies.map((e) => e.text),
      [...first.map((e) => e.text), "Recovered answer"],
    );

    // Later retries skip the reply, so the first one keeps the saved wrap-up
    // and command output flag.
    assert.deepEqual(replies.at(-1)?.wrap_up, wrapUp);
    assert.equal(replies.at(-1)?.command_output, true);

    assert.equal(ended.queue_paused, true);

    assert.deepEqual(
      ended.queue.map((m) => m.message),
      ["Wait for me"],
    );

    // Abandoning charges through the verified completion, not the click.
    assert.deepEqual(
      eventData(restart.store, task.id, "task.turn_ended")
        .filter((e) => e.turn === turn)
        .map((e) => e.runtime_ms),
      [1000],
    );

    assert.equal(
      (await removeTaskWorktree(restart, "alice", task.id)).status,
      "removed",
    );

    restart.resumeQueue("alice", task.id);

    await until(() => restart.idle());
    const completed = restart.store.get(task.id, "alice");
    assert.equal(completed.status, "completed", completed.error);

    assert.deepEqual(
      restart.store.messages.list(task.id).map((m) => m.message),
      ["Follow up", "Wait for me"],
    );
  } finally {
    await restart.close();
  }
});
