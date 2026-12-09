import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test, vi } from "vitest";

import {
  ARCHIVE_CLEANUP_DELAY_MS,
  cleanArchivedTasks,
} from "./archive-cleanup.ts";
import {
  cleanLater,
  input,
  pause,
  setup,
  TestProvider,
  until,
} from "./control-test-harness.ts";
import type { Control } from "./control.ts";
import { setTasksArchived } from "./task-archive.ts";
import { deleteTaskBranch, removeTaskWorktree } from "./task-worktree.ts";

test("worktree branches use the owner's prefix, and Git rejects invalid names", async () => {
  const { c, store, repo, dir } = await setup();

  try {
    assert.throws(() =>
      c.settings.update("alice", {
        set: { task: { worktree_branch_prefix: "a b/" } },
      }),
    );

    c.settings.update("alice", {
      set: { task: { worktree_branch_prefix: "work/" } },
    });

    const t = await c.start("alice", input(repo));
    await until(() => store.get(t.id, "alice").status === "completed");
    const name = `investigate-${t.id.slice(5, 11)}`;
    assert.equal(store.get(t.id, "alice").branch, `work/${name}`);

    assert.equal(
      store.get(t.id, "alice").workspace,
      join(dir, "worktrees", name),
    );

    execFileSync("git", [
      "-C",
      repo,
      "rev-parse",
      "--verify",
      `refs/heads/work/${name}`,
    ]);

    // Allowed characters can still form an invalid ref.
    c.settings.update("alice", {
      set: { task: { worktree_branch_prefix: "a..b/" } },
    });

    const bad = await c.start("alice", input(repo));
    await until(() => store.get(bad.id, "alice").status === "failed");

    assert.match(
      store.get(bad.id, "alice").error ?? "",
      /Invalid worktree branch/,
    );

    assert.equal(store.get(bad.id, "alice").workspace, undefined);
  } finally {
    await c.close();
  }
});

test("a stopped task's worktree is removed, keeping the branch, then the branch can be deleted", async () => {
  const { c, store, repo } = await setup();

  const branches = () =>
    execFileSync("git", [
      "-C",
      repo,
      "branch",
      "--list",
      "--format=%(refname:short)",
      "agent/*",
    ])
      .toString()
      .trim();

  const pins = () =>
    execFileSync("git", ["-C", repo, "for-each-ref", "refs/agent-tasks"])
      .toString()
      .trim();

  try {
    const running = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(running.id, "alice").pending_input);

    await assert.rejects(
      removeTaskWorktree(c, "alice", running.id),
      /Wait until the task stops/,
    );

    await c.interrupt("alice", running.id);
    const t = store.get(running.id, "alice");

    await assert.rejects(
      deleteTaskBranch(c, "alice", t.id),
      /Remove the worktree before deleting its branch/,
    );

    // Uncommitted work is listed, not discarded, until the user confirms.
    assert.ok(t.workspace);
    await writeFile(join(t.workspace, "draft.txt"), "draft\n");

    assert.deepEqual(await removeTaskWorktree(c, "alice", t.id), {
      status: "uncommitted",
      files: ["draft.txt"],
    });

    assert.deepEqual(await removeTaskWorktree(c, "alice", t.id, true), {
      status: "removed",
    });

    assert.equal(branches(), t.branch);
    assert.equal(store.get(t.id, "alice").workspace_removed, true);
    assert.equal(pins(), "");

    await assert.rejects(
      removeTaskWorktree(c, "alice", t.id),
      /already removed/,
    );

    assert.deepEqual(await deleteTaskBranch(c, "alice", t.id), {
      status: "deleted",
    });

    assert.equal(branches(), "");
    assert.equal(store.get(t.id, "alice").branch_deleted, true);
    assert.equal(pins(), "");

    // Each outcome is a task event.
    assert.deepEqual(
      store
        .events(t.id, "alice")
        .filter(
          (e) =>
            e.type.startsWith("task.worktree") ||
            e.type.startsWith("task.branch"),
        )
        .map((e) => [e.type, e.data]),
      [
        [
          "task.worktree_removed",
          { path: t.workspace, branch: t.branch, forced: true },
        ],
        ["task.branch_deleted", { branch: t.branch }],
      ],
    );

    // Another user can't act on the task.
    await assert.rejects(removeTaskWorktree(c, "bob", t.id));

    // The next message recreates the worktree: from its branch, or from the
    // base commit once the branch is gone too.
    const paused = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(paused.id, "alice").pending_input);
    await c.interrupt("alice", paused.id);
    await removeTaskWorktree(c, "alice", paused.id);
    await c.send("alice", paused.id, "Carry on", "user");
    await until(() => store.get(paused.id, "alice").status === "completed");
    const resumed = store.get(paused.id, "alice").workspace;
    assert.ok(resumed && existsSync(resumed));
    await removeTaskWorktree(c, "alice", paused.id);
    await deleteTaskBranch(c, "alice", paused.id);
    await c.send("alice", paused.id, "Once more", "user");
    await until(() => store.get(paused.id, "alice").turn === 3);
    await until(() => store.get(paused.id, "alice").status === "completed");
    const recreated = store.get(paused.id, "alice");
    assert.equal(branches(), recreated.branch);
    assert.ok(recreated.workspace);

    assert.equal(
      execFileSync("git", ["-C", recreated.workspace, "rev-parse", "HEAD"])
        .toString()
        .trim(),
      recreated.base_commit,
    );

    assert.deepEqual(
      store
        .events(paused.id, "alice")
        .filter((e) => e.type === "task.worktree_recreated")
        .map((e) => e.data),
      [{ from: "branch" }, { from: "base" }],
    );
  } finally {
    await c.close();
  }
});

test("archive cleanup a day later removes clean worktrees and keeps those with uncommitted changes", async () => {
  const { c, store, repo } = await setup();

  try {
    const clean = await c.start("alice", input(repo));
    const dirty = await c.start("alice", input(repo));

    await until(() =>
      [clean, dirty].every(
        (t) => store.get(t.id, "alice").status === "completed",
      ),
    );

    const dirtyPath = store.get(dirty.id, "alice").workspace;
    assert.ok(dirtyPath);
    await writeFile(join(dirtyPath, "draft.txt"), "draft\n");

    const { result, sessions } = setTasksArchived(
      c,
      "alice",
      [clean.id, dirty.id],
      true,
    );

    assert.deepEqual(result, { task_ids: [clean.id, dirty.id], skipped: [] });
    await sessions;
    // Cleanup isn't due yet.
    await cleanArchivedTasks(c);
    assert.equal(store.get(clean.id, "alice").workspace_removed, undefined);
    await cleanLater(c);

    const archivedClean = store.get(clean.id, "alice");
    assert.equal(archivedClean.workspace_removed, true);
    assert.ok(archivedClean.workspace && !existsSync(archivedClean.workspace));

    execFileSync("git", [
      "-C",
      repo,
      "rev-parse",
      "--verify",
      `refs/heads/${archivedClean.branch}`,
    ]);

    assert.equal(store.get(dirty.id, "alice").workspace_removed, undefined);
    assert.ok(existsSync(join(dirtyPath, "draft.txt")));
  } finally {
    await c.close();
  }
});

test("an archived task keeps its pin and worktree for a day, and returns without them after cleanup", async () => {
  const { c, store, repo } = await setup();

  try {
    const t = await c.start("alice", input(repo));
    await until(() => store.get(t.id, "alice").status === "completed");
    c.pins.setPins("alice", [{ task_id: t.id, pinned: true }]);

    const archive = (archived: boolean) =>
      setTasksArchived(c, "alice", [t.id], archived).sessions;

    const pin = () =>
      store.list("alice", { archived: "include" })[0]?.pinPosition ?? null;

    const { workspace } = store.get(t.id, "alice");
    assert.ok(workspace);
    await archive(true);
    await archive(false);
    assert.equal(pin(), 0);
    assert.ok(existsSync(workspace));

    await archive(true);
    await cleanLater(c);
    await archive(false);
    assert.equal(pin(), null);
    assert.ok(!existsSync(workspace));

    await c.send("alice", t.id, "Continue", "user");

    await until(() => {
      const task = store.get(t.id, "alice");

      return task.turn === 2 && task.status === "completed";
    });

    assert.ok(existsSync(workspace));
  } finally {
    await c.close();
  }
});

test("an undo during a session archive leaves the session unarchived", async () => {
  const changes: boolean[] = [];
  let release = () => {};

  const provider = Object.assign(new TestProvider(), {
    async setSessionArchived(_task: unknown, archived: boolean) {
      changes.push(archived);

      if (changes.length === 1) {
        await new Promise<void>((resolve) => (release = resolve));
      }
    },
  });

  const { c, store, repo } = await setup(provider);

  try {
    const t = await c.start("alice", input(repo));
    const next = await c.start("alice", input(repo));

    await until(() =>
      [t, next].every(
        (task) => store.get(task.id, "alice").status === "completed",
      ),
    );

    const archiving = setTasksArchived(c, "alice", [t.id], true).sessions;
    await until(() => changes.length === 1);
    const superseded = setTasksArchived(c, "alice", [next.id], true).sessions;
    await c.send("alice", next.id, "Continue", "parent");
    const undoing = setTasksArchived(c, "alice", [t.id], false).sessions;

    await c.send("alice", t.id, "Continue", "parent");
    assert.equal(store.get(t.id, "alice").status, "queued");

    // The undo and the next turn wait for the native archive.
    assert.deepEqual(changes, [true]);
    release();
    await Promise.all([archiving, superseded, undoing]);
    // The queued archive of the other task was superseded by its message.
    assert.deepEqual(changes, [true, false]);
    await until(() => store.get(t.id, "alice").turn === 2);
  } finally {
    release();
    await c.close();
  }
});

/**
 * Holds each worktree removal after Git removes it, until released in order.
 * `releaseAll` stops holding, so closing never waits on a held removal.
 */
function holdRemovals(c: Control) {
  const remove = c.workspaces.removeWorktree.bind(c.workspaces);
  const held: (() => void)[] = [];
  let holding = true;

  vi.spyOn(c.workspaces, "removeWorktree").mockImplementation(
    async (t, force) => {
      const result = await remove(t, force);
      if (holding) await new Promise<void>((resolve) => held.push(resolve));

      return result;
    },
  );

  return {
    held: () => held.length,
    release: () => held.shift()?.(),
    releaseAll: () => {
      holding = false;
      for (const resolve of held.splice(0)) resolve();
    },
  };
}

test("a worktree removal holds the task's next turn and its deletion until it finishes", async () => {
  const { c, store, repo } = await setup();
  const removals = holdRemovals(c);

  try {
    const t = await c.start("alice", input(repo));
    await until(() => store.get(t.id, "alice").status === "completed");
    const preview = await c.taskDeletionPreview("alice", [t.id], false);

    // Unarchiving and messaging the task during cleanup queues the turn.
    await setTasksArchived(c, "alice", [t.id], true).sessions;
    const cleanup = cleanLater(c);
    await until(() => removals.held() === 1);
    await c.send("alice", t.id, "Carry on", "user");
    assert.equal(store.get(t.id, "alice").status, "queued");

    // The removal makes the earlier preview stale, so deletion fails after
    // holding the task, and the queued turn still starts.
    const staleDeletion = c.delete("alice", t.id, false, preview.confirmation);
    removals.release();
    await assert.rejects(staleDeletion, /changed/);
    await cleanup;

    await until(() => {
      const task = store.get(t.id, "alice");

      return task.turn === 2 && task.status === "completed";
    });

    const resumed = store.get(t.id, "alice");
    assert.ok(resumed.workspace && existsSync(resumed.workspace));
    assert.equal(resumed.workspace_removed, undefined);

    // Deletion waits too, so removal can't save the deleted task again.
    const discard = vi.spyOn(c.workspaces, "discard");
    const removing = removeTaskWorktree(c, "alice", t.id);
    await until(() => removals.held() === 1);
    const deleting = c.delete("alice", t.id);
    assert.equal(discard.mock.calls.length, 0);
    removals.release();
    await Promise.all([removing, deleting]);
    assert.equal(store.find(t.id, "alice"), undefined);
  } finally {
    removals.releaseAll();
    await c.close();
  }
});

test("archive cleanup continues past a task deleted during an earlier removal", async () => {
  const { c, store, repo } = await setup();
  const removals = holdRemovals(c);

  try {
    const first = (await c.start("alice", input(repo))).id;
    const deleted = (await c.start("alice", input(repo))).id;
    const last = (await c.start("alice", input(repo))).id;
    const ids = [first, deleted, last];

    await until(() =>
      ids.every((id) => store.get(id, "alice").status === "completed"),
    );

    await setTasksArchived(c, "alice", ids, true).sessions;
    const cleanup = cleanLater(c);
    await until(() => removals.held() === 1);
    await c.delete("alice", deleted);
    removals.release();
    await until(() => removals.held() === 1);
    removals.release();
    await cleanup;

    assert.equal(store.get(first, "alice").workspace_removed, true);
    assert.equal(store.get(last, "alice").workspace_removed, true);
  } finally {
    removals.releaseAll();
    await c.close();
  }
});

test("archiving again during cleanup cancels the old cleanup and waits a day", async () => {
  const { c, store, repo } = await setup();
  const removals = holdRemovals(c);

  try {
    const first = (await c.start("alice", input(repo))).id;
    const second = (await c.start("alice", input(repo))).id;

    await until(() =>
      [first, second].every(
        (id) => store.get(id, "alice").status === "completed",
      ),
    );

    // The first archive is the oldest, so cleanup reaches it first.
    await setTasksArchived(c, "alice", [first], true).sessions;
    await pause(5);
    await setTasksArchived(c, "alice", [second], true).sessions;
    const cleanup = cleanLater(c);
    await until(() => removals.held() === 1);
    await setTasksArchived(c, "alice", [second], false).sessions;
    const rearchived = Date.now();
    await setTasksArchived(c, "alice", [second], true).sessions;
    removals.releaseAll();
    await cleanup;
    assert.equal(store.get(first, "alice").workspace_removed, true);
    assert.equal(store.get(second, "alice").workspace_removed, undefined);

    await cleanArchivedTasks(c, rearchived + ARCHIVE_CLEANUP_DELAY_MS - 1);
    assert.equal(store.get(second, "alice").workspace_removed, undefined);
    await cleanLater(c);
    assert.equal(store.get(second, "alice").workspace_removed, true);
  } finally {
    removals.releaseAll();
    await c.close();
  }
});

test("cleanup skips a task with a worktree change running, and a later sweep cleans it", async () => {
  const { c, store, repo } = await setup();
  const removals = holdRemovals(c);

  const due = () =>
    c.archive
      .dueForCleanup(
        new Date(Date.now() + ARCHIVE_CLEANUP_DELAY_MS).toISOString(),
      )
      .map((row) => row.task_id);

  try {
    const t = await c.start("alice", input(repo));
    await until(() => store.get(t.id, "alice").status === "completed");
    await setTasksArchived(c, "alice", [t.id], true).sessions;
    const removing = removeTaskWorktree(c, "alice", t.id);
    await until(() => removals.held() === 1);
    await cleanLater(c);
    assert.deepEqual(due(), [t.id]);
    removals.release();
    await removing;
    await cleanLater(c);
    assert.deepEqual(due(), []);
  } finally {
    removals.releaseAll();
    await c.close();
  }
});

test("startup cleans up archives that fell due while the service was stopped", async () => {
  const { c, store, repo } = await setup();
  const t = await c.start("alice", input(repo));
  await until(() => store.get(t.id, "alice").status === "completed");
  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    vi.setSystemTime(Date.now() - 2 * ARCHIVE_CLEANUP_DELAY_MS);
    await setTasksArchived(c, "alice", [t.id], true).sessions;
  } finally {
    vi.useRealTimers();
  }

  await c.recover();
  await until(() => store.get(t.id, "alice").workspace_removed === true);
});

test("shutdown waits for a worktree removal and stops archive cleanup", async () => {
  const provider = new TestProvider();
  const closeProvider = vi.fn(async () => {});
  provider.close = closeProvider;
  const { c, store, repo } = await setup(provider);
  const removals = holdRemovals(c);
  const closeStore = vi.spyOn(store, "close");

  try {
    const first = (await c.start("alice", input(repo))).id;
    const second = (await c.start("alice", input(repo))).id;

    await until(() =>
      [first, second].every(
        (id) => store.get(id, "alice").status === "completed",
      ),
    );

    await setTasksArchived(c, "alice", [first, second], true).sessions;
    const cleanup = cleanLater(c);
    await until(() => removals.held() === 1);
    const closing = c.close();

    // The removal still has to save the task, so the store stays open.
    await until(() => closeProvider.mock.calls.length === 1);
    assert.equal(closeStore.mock.calls.length, 0);
    removals.release();
    await Promise.all([closing, cleanup]);
    assert.equal(vi.mocked(c.workspaces.removeWorktree).mock.calls.length, 1);
  } finally {
    // The harness closes the service after the test.
    removals.releaseAll();
  }
});

test("deletion removes task data, managed Git resources and selected sessions", async () => {
  const provider = new TestProvider();
  const { c, store, repo } = await setup(provider);

  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, ...args])
      .toString()
      .trim();

  const branches = () =>
    git("branch", "--list", "--format=%(refname:short)", "agent/*");

  const sessions: string[] = [];

  provider.deleteSession = async (t) => {
    sessions.push(t.id);
  };

  try {
    const t = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(t.id, "alice").pending_input);
    const stopped = store.get(t.id, "alice");
    assert.ok(stopped.workspace && existsSync(stopped.workspace));

    assert.equal(branches(), stopped.branch);

    assert.equal(git("for-each-ref", "refs/agent-tasks"), "");

    await assert.rejects(c.delete("bob", t.id), /not found/);
    assert.deepEqual(sessions, []);

    await c.send("alice", t.id, "Follow up", "user", {
      delivery: "queue",
      request_id: "retry",
    });

    const receipts = () =>
      store.database.client
        .prepare("SELECT COUNT(*) AS count FROM task_send_receipts")
        .get()?.count;

    assert.equal(receipts(), 1);

    await c.interrupt("alice", t.id);
    const preview = await c.taskDeletionPreview("alice", [t.id], true);

    const deleted = await c.delete("alice", t.id, true, preview.confirmation);
    assert.deepEqual(deleted, { status: "deleted" });

    assert.deepEqual(sessions, [t.id]);
    assert.throws(() => store.get(t.id, "alice"), /Task not found/);

    assert.equal(store.lastEventId(t.id), 0);
    assert.equal(receipts(), 0);

    assert.equal(existsSync(stopped.workspace), false);

    assert.equal(branches(), "");

    assert.equal(git("for-each-ref", "refs/agent-tasks").includes(t.id), false);
  } finally {
    await c.close();
  }
});

test("tasks without a recorded session leave session deletion available for the rest", async () => {
  const fixture = new TestProvider();
  const { c, store, repo } = await setup(fixture);
  const sessions: string[] = [];
  const verify = fixture.sessionDeletionStatus.bind(fixture);

  fixture.deleteSession = async (t) => {
    sessions.push(t.id);
  };

  const stopped = async () => {
    const task = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(task.id, "alice").pending_input);
    await c.interrupt("alice", task.id);

    return store.get(task.id, "alice");
  };

  try {
    const recorded = await stopped();
    const unrecorded = await stopped();
    delete unrecorded.session_id;
    store.save(unrecorded);
    const selection = [recorded.id, unrecorded.id];
    const preview = await c.taskDeletionPreview("alice", selection, true);

    assert.equal(preview.sessionDeletion.available, true);
    assert.ok(preview.confirmation);

    const target = (id: string) => preview.tasks.find((task) => task.id === id);

    assert.ok(target(recorded.id)?.session);
    assert.equal(target(unrecorded.id)?.sessionRecorded, false);

    // An unverified session still blocks the batch and names its task.
    fixture.sessionDeletionStatus = async (task) =>
      task.id === recorded.id
        ? { available: false, message: "Unverified." }
        : verify(task);

    assert.deepEqual(
      (await c.taskDeletionPreview("alice", selection, true)).sessionDeletion,
      { available: false, message: `Unverified. Task: ${recorded.title}` },
    );

    fixture.sessionDeletionStatus = verify;
    await c.delete("alice", selection, true, preview.confirmation);
    assert.deepEqual(sessions, [recorded.id]);
    assert.deepEqual(store.list("alice", {}), []);
  } finally {
    await c.close();
  }
});

test("deletion locks execution and duplicate cleanup until it finishes", async () => {
  const provider = new TestProvider();
  const { c, store, repo } = await setup(provider);
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  let deleting = false;

  provider.deleteSession = async () => {
    deleting = true;
    await pending;
  };

  try {
    const task = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(task.id, "alice").pending_input);
    await c.interrupt("alice", task.id);
    const preview = await c.taskDeletionPreview("alice", [task.id], true);
    const deletion = c.delete("alice", task.id, true, preview.confirmation);
    await until(() => deleting);

    await assert.rejects(
      c.send("alice", task.id, "Resume", "user"),
      /being deleted/,
    );

    await assert.rejects(
      c.send("alice", task.id, "Resume", "user", { delivery: "queue" }),
      /being deleted/,
    );

    await assert.rejects(c.interrupt("alice", task.id), /being deleted/);

    await assert.rejects(c.delete("alice", task.id), /being deleted/);

    release();
    await deletion;
    assert.throws(() => store.get(task.id, "alice"), /not found/);
  } finally {
    release?.();
    await c.close();
  }
});

test("a follow-up already awaiting project validation cannot resurrect a deleted task", async () => {
  const { c, store, repo } = await setup();
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  let validating = false;

  try {
    const task = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(task.id, "alice").pending_input);
    await c.interrupt("alice", task.id);

    c.projects = {
      resolve: async () => {
        validating = true;
        await pending;
      },
    } as unknown as typeof c.projects;

    const continuation = c.send("alice", task.id, "Continue", "user");
    // Attach the rejection assertion before cleanup can make filesystem checks fail.
    const rejected = assert.rejects(continuation, /not found|removed|ENOENT/);
    await until(() => validating);
    await c.delete("alice", task.id);
    release();
    await rejected;
    assert.throws(() => store.get(task.id, "alice"), /not found/);
  } finally {
    release?.();
    await c.close();
  }
});

test("deleting a task keeps a worktree outside the managed folder and its branch", async () => {
  const { c, store, repo, dir } = await setup();

  try {
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    const moved = store.get(task.id, "alice");
    const outside = join(dir, "outside-worktree");
    assert.ok(moved.workspace);

    execFileSync("git", [
      "-C",
      repo,
      "worktree",
      "move",
      moved.workspace,
      outside,
    ]);

    moved.workspace = outside;
    store.save(moved);

    const preview = await c.taskDeletionPreview("alice", [task.id], false);

    assert.deepEqual(preview.tasks[0]?.retainedWorktree, {
      worktree: outside,
      branch: moved.branch,
    });

    await c.delete("alice", task.id, false, preview.confirmation);
    assert.throws(() => store.get(task.id, "alice"), /not found/);
    assert.equal(existsSync(outside), true);
    assert.equal(await c.workspaces.branchExists(moved), true);
  } finally {
    await c.close();
  }
});

test("changed worktree targets refuse reviewed deletion and keep repurposed checkouts", async () => {
  const { c, store, repo } = await setup();

  try {
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    const stopped = store.get(task.id, "alice");
    const { workspace, branch } = stopped;
    assert.ok(workspace && branch);
    const reviewed = await c.workspaces.deletion(stopped);

    const commit = (message: string) => {
      execFileSync("git", [
        "-C",
        workspace,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--allow-empty",
        "-qm",
        message,
      ]);
    };

    commit("new branch tip");

    await assert.rejects(
      c.workspaces.discard(stopped, reviewed.version),
      /Worktree or branch changed/,
    );

    assert.equal(existsSync(workspace), true);
    assert.equal(await c.workspaces.branchExists(stopped), true);

    execFileSync("git", ["-C", workspace, "checkout", "-qb", "user-work"]);

    await assert.rejects(
      c.delete("alice", stopped.id),
      /different branch or repository/,
    );

    const kept = store.get(stopped.id, "alice").workspace;
    assert.ok(kept && existsSync(kept));
    assert.equal(await c.workspaces.branchExists(stopped), true);

    assert.equal(
      execFileSync("git", ["-C", workspace, "branch", "--show-current"])
        .toString()
        .trim(),
      "user-work",
    );

    execFileSync("git", ["-C", workspace, "checkout", "-q", branch]);

    const approved = await c.workspaces.deletion(stopped);
    const inspect = c.workspaces.deletion.bind(c.workspaces);

    const inspection = vi
      .spyOn(c.workspaces, "deletion")
      .mockImplementationOnce(async (target) => {
        const resources = await inspect(target);
        commit("new work during cleanup");

        return resources;
      });

    try {
      await assert.rejects(
        c.workspaces.discard(stopped, approved.version),
        /branch changed during cleanup/,
      );

      assert.equal(existsSync(workspace), false);
      assert.equal(await c.workspaces.branchExists(stopped), true);
    } finally {
      inspection.mockRestore();
    }
  } finally {
    await c.close();
  }
});
