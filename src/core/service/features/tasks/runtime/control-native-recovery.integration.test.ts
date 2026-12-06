import assert from "node:assert/strict";

import { test, vi } from "vitest";

import type { Task } from "../../../../shared/tasks/model.ts";
import { callTool } from "../../../platform/server/tools.ts";
import { ExecutionLost, RunError } from "../../providers/run-error.ts";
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
import { removeTaskWorktree } from "./task-worktree.ts";

test("a receipt found at turn end preserves the order of later steers", async () => {
  const worker = durableProvider();
  const ready = Promise.withResolvers<void>();
  const receipt = Promise.withResolvers<string>();

  vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    const checkpoint = ctx.execution;
    assert.ok(checkpoint);

    ctx.acceptSteers((steer) => {
      checkpoint.submitting(steer.id);

      return true;
    });

    ready.resolve();
    const id = await receipt.promise;
    checkpoint.closeSteers();
    ctx.steerTaken(id);

    return { reply: "Done" };
  });

  const { c, repo, store } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await ready.promise;
  const first = await c.send("alice", task.id, "first", "user");
  await c.send("alice", task.id, "second", "user");
  await c.send("alice", task.id, "third", "user");
  receipt.resolve(first.message_id);
  await until(() => store.get(task.id, "alice").status === "completed");

  assert.deepEqual(
    store.messages.list(task.id).map((message) => message.message),
    ["first", "second", "third"],
  );
});

test.each([true, false])(
  "uncertain steer choice survives restart (resend %s)",
  async (resend) => {
    const provider = durableProvider();
    const gate = Promise.withResolvers<void>();
    const submissions: (string | undefined)[] = [];
    const attempts: string[] = [];

    const run = vi
      .spyOn(provider, "run")
      .mockImplementation(async (ctx, prompt) => {
        const checkpoint = ctx.execution;
        assert.ok(checkpoint);
        submissions.push(checkpoint.submissionId);
        checkpoint.save({ started: true });

        if (ctx.task.turn === 1) {
          ctx.acceptSteers((steer) => {
            if (checkpoint.submitting(steer.id)) attempts.push(steer.id);

            return true;
          });

          ctx.signal.addEventListener("abort", () => gate.resolve(), {
            once: true,
          });

          await gate.promise;
        }

        return { reply: prompt };
      });

    const { c, store, repo, db } = await setup(provider, 1);
    const task = await c.start("alice", input(repo));
    await until(() => run.mock.calls.length === 1);

    const first = await c.send("alice", task.id, "first", "parent", {
      request_id: "first",
    });

    const again = await c.send("alice", task.id, "first", "parent", {
      request_id: "first",
    });

    assert.equal(first.message_id, again.message_id);
    assert.deepEqual(attempts, [first.message_id]);

    assert.equal(
      store.get(task.id, "alice").pending_steers[0]?.submission,
      "attempted",
    );

    await c.send("alice", task.id, "later", "user", { delivery: "interrupt" });

    assert.deepEqual(
      store.get(task.id, "alice").queue.map((m) => [m.message, m.submission]),
      [
        ["first", "uncertain"],
        ["later", undefined],
      ],
    );

    await c.close();

    const restart = () =>
      new Control(new Store(db), c.workspaces, c.providers, 1);

    const resumed = restart();

    try {
      await resumed.recover();
      assert.equal(run.mock.calls.length, 1);
      assert.throws(() => resumed.resumeQueue("alice", task.id), /Resolve/);
      const args = { task_id: task.id, message_id: first.message_id, resend };

      await assert.rejects(
        callTool(
          resumed,
          "alice",
          "app_resolve_steer_delivery",
          args,
          "parent",
        ),
        /user interface/,
      );

      await callTool(
        resumed,
        "alice",
        "app_resolve_steer_delivery",
        args,
        "user",
      );

      await callTool(
        resumed,
        "alice",
        "app_resolve_steer_delivery",
        args,
        "user",
      );

      await until(
        () => resumed.store.get(task.id, "alice").status === "completed",
      );

      const saved = resumed.store.get(task.id, "alice").steer_decisions?.[
        first.message_id
      ];

      assert.equal(saved?.resend, resend);

      if (resend) {
        assert.ok(saved?.submission_id);
        assert.notEqual(saved.submission_id, first.message_id);
        assert.equal(submissions[1], saved.submission_id);
      }

      assert.deepEqual(
        resumed.store.messages.list(task.id).map((m) => m.message),
        resend ? ["first", "later"] : ["later"],
      );
    } finally {
      await resumed.close();
    }

    const final = restart();

    try {
      await final.recover();
      final.resolveSteer("alice", task.id, first.message_id, resend, "user");
      assert.equal(run.mock.calls.length, resend ? 3 : 2);
    } finally {
      await final.close();
    }
  },
);

test.each([
  ["validation", "ordinary"],
  ["resume", "ordinary"],
  ["resume", "/compact"],
])(
  "a transient %s failure holds %s until explicit retry",
  async (stage, message) => {
    const worker = durableProvider();
    const { c, store, repo } = await setup(worker, 1);
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    const session = store.get(task.id, "alice").session_id;

    const busy = new RunError("session_busy", "Close the other client.");

    const fault =
      stage === "validation"
        ? vi
            .spyOn(worker.taskPolicy, "validateSession")
            .mockRejectedValueOnce(busy)
        : vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
            ctx.promptHeld();
            throw busy;
          });

    try {
      await c.send("alice", task.id, message, "user");
      await until(() => store.get(task.id, "alice").status === "failed");
      assert.equal(store.get(task.id, "alice").session_id, session);
      assert.ok(store.get(task.id, "alice").retry_pending);
      await c.send("alice", task.id, "later", "parent");
      assert.equal(store.get(task.id, "alice").queue[0]?.message, "later");
      c.resumeQueue("alice", task.id);
      await until(() => store.get(task.id, "alice").status === "completed");

      assert.deepEqual(
        store.messages.list(task.id).map((m) => m.message),
        [message, "later"],
      );
    } finally {
      fault.mockRestore();
    }
  },
);

test("a rejected native start leaves the input for the next follow-up", async () => {
  const worker = durableProvider();
  const { c, store, repo } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");

  const run = vi
    .spyOn(worker, "run")
    .mockRejectedValueOnce(new RunError("start_rejected", "Invalid start."));

  await c.send("alice", task.id, "Earlier input", "user");
  await until(() => store.get(task.id, "alice").status === "failed");
  assert.equal(store.get(task.id, "alice").retry_pending, undefined);
  await c.send("alice", task.id, "Later input", "user");
  await until(() => store.get(task.id, "alice").status === "completed");

  assert.match(
    run.mock.calls.at(-1)?.[1] ?? "",
    /Earlier input[\s\S]*Later input/,
  );
});

test("a command sent after rejected ordinary input gets its own turn", async () => {
  const worker = durableProvider();
  const { c, store, repo } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");

  const run = vi
    .spyOn(worker, "run")
    .mockRejectedValueOnce(new RunError("start_rejected", "Invalid start."));

  await c.send("alice", task.id, "Earlier input", "user");
  await until(() => store.get(task.id, "alice").status === "failed");
  const sent = await c.send("alice", task.id, "/compact", "parent");
  assert.equal(sent.state, "queued");
  await until(() => run.mock.calls.length === 3 && c.idle());
  assert.ok(run.mock.calls[1]?.[1].endsWith("Earlier input"));
  assert.equal(run.mock.calls[2]?.[0].command, "compact");
  assert.equal(run.mock.calls[2]?.[1], "/compact");

  assert.equal(
    eventData(store, task.id, "task.instruction").filter(
      (event) => event.message_id === sent.message_id,
    ).length,
    1,
  );
});

test("a command rejected at dispatch stays out of the next turn", async () => {
  const worker = durableProvider();
  const { c, store, repo } = await setup(worker);
  const run = vi.spyOn(worker, "run");

  const task = await c.start(
    "alice",
    input(repo, "/compact is the subject of this task"),
  );

  await until(() => store.get(task.id, "alice").status === "completed");

  assert.deepEqual(
    run.mock.calls.map(([ctx]) => ctx.command),
    [undefined],
  );

  run.mockImplementationOnce(async (ctx) => {
    assert.equal(ctx.command, "compact");
    throw new RunError("start_rejected", "Native command unavailable.");
  });

  await c.send("alice", task.id, "/compact", "parent");

  await until(
    () => store.get(task.id, "alice").error_code === "command_rejected",
  );

  await c.send("alice", task.id, "Continue normally", "user");
  await until(() => store.get(task.id, "alice").status === "completed");
  const last = run.mock.calls.at(-1);
  assert.ok(last);
  const [ctx, prompt] = last;
  assert.equal(ctx.command, undefined);
  assert.ok(prompt.endsWith("Continue normally"));
  assert.ok(!prompt.includes("/compact"));
});

test.each(["ordinary", "/compact"])(
  "confirmed missing native history handles %s",
  async (message) => {
    const worker = durableProvider();
    const { c, store, repo } = await setup(worker);
    const task = await c.start("alice", input(repo, "Review the parser"));
    await until(() => store.get(task.id, "alice").status === "completed");

    const run = vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
      ctx.promptHeld();
      throw new RunError("session_missing");
    });

    await c.send("alice", task.id, message, "user");

    if (message === "/compact") {
      await until(() => store.get(task.id, "alice").status === "failed");

      assert.equal(
        store.get(task.id, "alice").error_code,
        "command_needs_session",
      );

      assert.equal(run.mock.calls.length, 1);
    } else {
      await until(() => store.get(task.id, "alice").status === "completed");
      assert.match(run.mock.calls[1]?.[1] ?? "", /continues in a new session/);
      assert.ok(run.mock.calls[1]?.[1].endsWith(message));

      assert.deepEqual(eventData(store, task.id, "task.session_started"), [
        { reason: "session_unavailable" },
      ]);
    }
  },
);

test("a budget increase on a send releases older messages in order", async () => {
  const { c, repo, store } = await setup();
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");
  const exhausted = store.get(task.id, "alice");
  exhausted.budget.max_runtime_minutes = 1;
  exhausted.runtime_ms = 60000;
  store.save(exhausted);
  await c.send("alice", task.id, "first", "parent");

  await c.send("alice", task.id, "second", "user", {
    budget: { max_runtime_minutes: 2 },
  });

  await until(
    () =>
      store.get(task.id, "alice").turn === 3 &&
      store.get(task.id, "alice").status === "completed",
  );

  assert.deepEqual(
    store.messages.list(task.id).map((m) => m.message),
    ["first", "second"],
  );
});

test("a published root retains its slot and hands off the queued message exactly once", async () => {
  const worker = durableProvider();
  const ready = Promise.withResolvers<void>();
  const followUp = Promise.withResolvers<void>();

  const run = vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    const execution = ctx.execution;
    assert.ok(execution);
    execution.save({ owner: "first" });
    execution.publishRoot({ reply: "first" }, Date.now());
    ready.resolve();
    await followUp.promise;
    const deadline = ctx.task.execution?.deadline;

    assert.throws(
      () =>
        execution.nextRoot(() => {
          throw new Error("checkpoint failed");
        }),
      /checkpoint failed/,
    );

    assert.equal(ctx.task.turn, 1);
    assert.equal(ctx.task.queue[0]?.message, "continue");

    const next = execution.nextRoot((promptId) => ({
      owner: "first",
      promptId,
    }));

    assert.ok(next);
    assert.equal(ctx.task.execution?.deadline, deadline);
    assert.equal(ctx.task.turn, 2);
    assert.ok(next.submission.text.endsWith("continue"));
    assert.deepEqual(ctx.task.execution?.state, next.state);
    execution.publishRoot({ reply: "second" }, Date.now());
    throw new RunError("execution_lost");
  });

  const { c, repo, store } = await setup(worker, 1);
  const root = await c.start("alice", input(repo));
  await ready.promise;
  const other = await c.start("alice", input(repo));
  await c.send("alice", root.id, "later", "user", { delivery: "queue" });
  const message = await c.send("alice", root.id, "continue", "user");
  const reordered = c.steerQueued("alice", root.id, message.message_id);
  assert.equal(reordered.queue[0]?.id, message.message_id);
  assert.deepEqual(reordered.pending_steers, []);
  assert.equal(message.state, "queued");
  assert.equal(store.get(other.id, "alice").status, "queued");
  followUp.resolve();
  await until(() => store.get(other.id, "alice").status === "completed");
  assert.equal(run.mock.calls.length, 2);
  assert.equal(store.get(root.id, "alice").error_code, "execution_lost");

  assert.deepEqual(
    eventData(store, root.id, "agent.reply").map((e) => e.text),
    ["first", "second"],
  );

  assert.deepEqual(
    eventData(store, root.id, "task.turn_ended").map((e) => e.turn),
    [1, 2],
  );

  assert.deepEqual(
    store.messages.list(root.id).map((m) => m.id),
    [message.message_id],
  );
});

test.each([2, null])(
  "a retained follow-up applies the new runtime limit (%s) at handoff",
  async (limit) => {
    const started = Promise.withResolvers<RunContext>();
    const finish = Promise.withResolvers<void>();
    const worker = durableProvider();

    worker.run = async (ctx) => {
      ctx.execution?.publishRoot({ reply: "first" }, Date.now());
      started.resolve(ctx);
      await finish.promise;

      return { reply: "second" };
    };

    const { c, repo, store } = await setup(worker);

    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

      const task = await c.start("alice", {
        ...input(repo),
        budget: { max_runtime_minutes: 1 },
      });

      const ctx = await started.promise;
      const original = ctx.task.execution?.deadline;
      assert.ok(original);
      await vi.advanceTimersByTimeAsync(30_000);

      await c.send("alice", task.id, "continue", "user", {
        budget: { max_runtime_minutes: limit },
      });

      assert.equal(ctx.task.execution?.deadline, original);
      assert.ok(ctx.execution?.nextRoot(() => ({})));

      assert.equal(
        store.get(task.id, "alice").execution?.deadline,
        limit === null ? null : original + 60_000,
      );

      await vi.advanceTimersByTimeAsync(30_000);
      assert.equal(ctx.signal.aborted, false);
      await vi.advanceTimersByTimeAsync(60_000);
      assert.equal(ctx.signal.aborted, limit !== null);
    } finally {
      vi.useRealTimers();
      finish.resolve();
      await c.close();
    }
  },
);

/** Saves `task` as a running turn the service owned before it restarted. */
function saveRunningTurn(
  c: Control,
  store: Store,
  task: Task,
  extra: Partial<Task> = {},
) {
  Object.assign(task, store.get(task.id, "alice"), {
    status: "running",
    turn: 2,
    run_started_at: new Date().toISOString(),
    execution: {
      turn: 2,
      owner: c.sessionOwner(task.provider),
      sent_before: 0,
      deadline: null,
      state: { tracked: "native" },
    },
    ...extra,
  });

  store.save(task);
}

test("a turn lost across restart ends at once while its worker stops", async () => {
  const worker = durableProvider();
  const stopped = Promise.withResolvers<{ promptHeld: boolean }>();
  worker.release.mockReturnValueOnce(stopped.promise);
  const { c, store, repo } = await setup(worker, 1);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");

  saveRunningTurn(c, store, task, {
    queue: [
      { id: "later", message: "later", from: "parent", delivery: "queue" },
    ],
  });

  // Startup doesn't wait for the worker to stop.
  await c.recover();
  const saved = store.get(task.id, "alice");
  assert.equal(saved.status, "interrupted");
  assert.equal(saved.execution, undefined);
  assert.deepEqual(saved.worker?.state, { tracked: "native" });
  assert.equal(saved.queue_paused, true);
  assert.deepEqual(worker.release.mock.lastCall?.[0], { tracked: "native" });

  // The next turn and workspace changes wait for the worker.
  c.resumeQueue("alice", task.id);
  assert.equal(store.get(task.id, "alice").status, "queued");
  assert.throws(() => c.idleWorktreeTask("alice", task.id), /Wait until/);

  assert.match(
    (await c.taskDeletionPreview("alice", [task.id], false)).blocked ?? "",
    /worker to stop/,
  );

  stopped.resolve({ promptHeld: false });
  await until(() => store.get(task.id, "alice").status === "completed");
  assert.equal(store.get(task.id, "alice").worker, undefined);
  assert.equal(store.messages.list(task.id).at(-1)?.message, "later");
});

test("a reply published before a restart stays completed and appears once", async () => {
  const worker = durableProvider();
  const { c, store, repo } = await setup(worker, 1);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");
  const replies = eventData(store, task.id, "agent.reply").length;

  saveRunningTurn(c, store, task, {
    execution: {
      turn: 2,
      owner: c.sessionOwner(task.provider),
      sent_before: 0,
      deadline: null,
      root_finished: true,
      state: { tracked: "native" },
    },
  });

  await c.recover();
  const saved = store.get(task.id, "alice");
  assert.equal(saved.status, "completed");
  assert.equal(saved.error, undefined);
  assert.equal(eventData(store, task.id, "agent.reply").length, replies);
  await until(() => !store.get(task.id, "alice").worker);
});

test("a worker still running after its turn holds the next turn across restart", async () => {
  const worker = durableProvider();

  worker.release
    .mockRejectedValueOnce(new RunError("shutdown_unconfirmed"))
    .mockResolvedValueOnce({ promptHeld: false });

  const run = vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    ctx.execution?.save({ tracked: "native" });
    ctx.execution?.publishRoot({ reply: "first" }, Date.now());
    throw new RunError("shutdown_unconfirmed", "Codex is still running.");
  });

  const { c, store, repo, db } = await setup(worker, 1);
  const task = await c.start("alice", input(repo));
  await until(() => worker.release.mock.calls.length === 1);
  const saved = store.get(task.id, "alice");
  assert.equal(saved.status, "completed");
  assert.equal(saved.execution, undefined);
  assert.deepEqual(saved.worker?.state, { tracked: "native" });

  await c.send("alice", task.id, "later", "user");
  assert.equal(store.get(task.id, "alice").status, "queued");
  await c.close();
  const resumed = new Control(new Store(db), c.workspaces, c.providers, 1);

  try {
    await resumed.recover();

    await until(
      () => resumed.store.get(task.id, "alice").status === "completed",
    );

    assert.equal(worker.release.mock.calls.length, 2);
    assert.equal(resumed.store.get(task.id, "alice").worker, undefined);

    assert.ok(run.mock.lastCall?.[1].endsWith("later"));

    assert.equal(
      eventData(resumed.store, task.id, "agent.reply")[0]?.text,
      "first",
    );
  } finally {
    await resumed.close();
  }
});

test.each(["prompt held", "crash"])(
  "a released worker that reports a %s holds the task for retry",
  async (outcome) => {
    const worker = durableProvider();

    if (outcome === "crash") {
      worker.release.mockRejectedValueOnce(new ExecutionLost("Exited."));
    } else {
      worker.release.mockResolvedValueOnce({ promptHeld: true });
    }

    const { c, store, repo } = await setup(worker, 1);
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    store.messages.add(task.id, { id: "held", message: "held", from: "user" });
    saveRunningTurn(c, store, task, { instructions_sent: 1 });
    await c.recover();
    await until(() => !store.get(task.id, "alice").worker);
    const saved = store.get(task.id, "alice");
    assert.ok(saved.retry_pending);

    if (outcome === "crash") {
      assert.equal(saved.error_code, "execution_lost");

      assert.equal(
        (await removeTaskWorktree(c, "alice", task.id)).status,
        "confirmation_required",
      );

      return;
    }

    assert.equal(saved.status, "interrupted");
    assert.equal(saved.instructions_sent, 0);
    const run = vi.spyOn(worker, "run");
    c.resumeQueue("alice", task.id);
    await until(() => store.get(task.id, "alice").status === "completed");
    assert.ok(run.mock.lastCall?.[1].endsWith("held"));
  },
);
