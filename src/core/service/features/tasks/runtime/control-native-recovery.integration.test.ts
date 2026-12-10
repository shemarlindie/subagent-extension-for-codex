import assert from "node:assert/strict";

import { test, vi } from "vitest";

import { callTool } from "../../../platform/server/tools.ts";
import { RunError } from "../../providers/run-error.ts";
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

test("a receipt found at turn end preserves the order of later steers", async () => {
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  const ready = Promise.withResolvers<void>();
  const receipt = Promise.withResolvers<string>();

  vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    const { execution } = ctx;
    assert.ok(execution);

    ctx.acceptSteers((steer) => {
      execution.submitting(steer.id);

      return true;
    });

    ready.resolve();
    const id = await receipt.promise;
    execution.closeSteers();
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
    store.messages.delivered(task.id).map((message) => message.message),
    ["first", "second", "third"],
  );
});

test("a taken steer lets the next one submit in the same turn", async () => {
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  const submitted: string[] = [];
  const ready = Promise.withResolvers<void>();
  const taken = Promise.withResolvers<string>();
  const finish = Promise.withResolvers<void>();

  vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    const { execution } = ctx;
    assert.ok(execution);

    ctx.acceptSteers((steer) => {
      if (execution.submitting(steer.id)) submitted.push(steer.id);

      return true;
    });

    ready.resolve();
    ctx.steerTaken(await taken.promise);
    await finish.promise;

    return { reply: "Done" };
  });

  const { c, repo } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await ready.promise;
  const first = await c.send("alice", task.id, "first", "user");
  const second = await c.send("alice", task.id, "second", "user");
  assert.deepEqual(submitted, [first.message_id]);
  taken.resolve(first.message_id);

  try {
    await until(() => submitted.length === 2);
  } finally {
    finish.resolve();
  }

  assert.deepEqual(submitted, [first.message_id, second.message_id]);
});

test.each([true, false])(
  "uncertain steer choice survives restart (resend %s)",
  async (resend) => {
    const provider = new TestProvider();
    const gate = Promise.withResolvers<void>();
    const submissions: (string | undefined)[] = [];
    const attempts: string[] = [];

    const run = vi
      .spyOn(provider, "run")
      .mockImplementation(async (ctx, prompt) => {
        const { execution } = ctx;
        assert.ok(execution);
        submissions.push(execution.submissionId);

        if (ctx.task.turn === 1) {
          ctx.acceptSteers((steer) => {
            if (execution.submitting(steer.id)) attempts.push(steer.id);

            return true;
          });

          ctx.signal.addEventListener("abort", () => gate.resolve(), {
            once: true,
          });

          await gate.promise;
        }

        return { reply: prompt };
      });

    const worker = Object.assign(provider, {
      retainsExecution: true as const,
    });

    const { c, store, repo, db } = await setup(worker, 1);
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

    const resumed = new Control(new Store(db), c.workspaces, c.providers, 1);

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

      if (resend) {
        assert.ok(submissions[1]);
        assert.notEqual(submissions[1], first.message_id);
      }

      assert.deepEqual(
        resumed.store.messages.delivered(task.id).map((m) => m.message),
        resend ? ["first", "later"] : ["later"],
      );
    } finally {
      await resumed.close();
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
    const worker = Object.assign(new TestProvider(), {
      retainsExecution: true as const,
    });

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
            ctx.promptSent();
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
        store.messages.delivered(task.id).map((m) => m.message),
        [message, "later"],
      );
    } finally {
      fault.mockRestore();
    }
  },
);

test("rejected input waits for the next follow-up, and a command gets its own turn", async () => {
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  const { c, store, repo } = await setup(worker);
  const task = await c.start("alice", input(repo));
  await until(() => store.get(task.id, "alice").status === "completed");

  const run = vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    ctx.promptSent();
    throw new RunError("start_rejected", "Invalid start.");
  });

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
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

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
    const worker = Object.assign(new TestProvider(), {
      retainsExecution: true as const,
    });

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

      await c.send("alice", task.id, "Go on", "user");
      await until(() => store.get(task.id, "alice").status === "completed");
      assert.equal(run.mock.calls.length, 2);
      assert.ok(!run.mock.calls[1]?.[1].endsWith("/compact\n\nGo on"));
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
    store.messages.delivered(task.id).map((m) => m.message),
    ["first", "second"],
  );
});

test("a published root retains its slot and hands off the queued message exactly once", async () => {
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  const ready = Promise.withResolvers<void>();
  const followUp = Promise.withResolvers<void>();

  const run = vi.spyOn(worker, "run").mockImplementationOnce(async (ctx) => {
    const execution = ctx.execution;
    assert.ok(execution);
    execution.publishRoot({ reply: "first" }, Date.now());
    ready.resolve();
    await followUp.promise;
    assert.equal(ctx.task.queue[0]?.message, "continue");
    const next = execution.nextRoot();
    assert.ok(next);
    assert.equal(ctx.task.turn, 2);
    assert.ok(next.submission.text.endsWith("continue"));
    execution.publishRoot({ reply: "second" }, Date.now());
    assert.equal(execution.nextRoot()?.submission.text, "later");
    throw new RunError("execution_lost");
  });

  const { c, repo, store } = await setup(worker, 1);
  const root = await c.start("alice", input(repo));
  await ready.promise;
  const other = await c.start("alice", input(repo));
  const later = await c.send("alice", root.id, "later", "user");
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
    [1, 2, 3],
  );

  assert.deepEqual(
    store.messages.delivered(root.id).map((m) => m.id),
    [message.message_id, later.message_id],
  );
});

test.each([2, null])(
  "a retained follow-up applies the new runtime limit (%s) at handoff",
  async (limit) => {
    const started = Promise.withResolvers<RunContext>();
    const finish = Promise.withResolvers<void>();

    const worker = Object.assign(new TestProvider(), {
      retainsExecution: true as const,
    });

    worker.run = async (ctx) => {
      ctx.execution?.publishRoot({ reply: "first" }, Date.now());
      started.resolve(ctx);
      await finish.promise;

      return { reply: "second" };
    };

    const { c, repo } = await setup(worker);

    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

      const task = await c.start("alice", {
        ...input(repo),
        budget: { max_runtime_minutes: 1 },
      });

      const ctx = await started.promise;
      const active = c.active.get(task.id);
      const original = active?.deadline;
      assert.ok(original);
      await vi.advanceTimersByTimeAsync(30_000);

      await c.send("alice", task.id, "continue", "user", {
        budget: { max_runtime_minutes: limit },
      });

      assert.equal(active?.deadline, original);
      assert.ok(ctx.execution?.nextRoot());

      assert.equal(active?.deadline, limit === null ? null : original + 60_000);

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

test("a retained handoff after the budget is spent leaves the message queued", async () => {
  const started = Promise.withResolvers<RunContext>();
  const finish = Promise.withResolvers<void>();

  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  worker.run = async (ctx) => {
    ctx.execution?.publishRoot({ reply: "first" }, Date.now());
    started.resolve(ctx);
    await finish.promise;

    return { reply: "done" };
  };

  const { c, repo, store } = await setup(worker);

  try {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

    const task = await c.start("alice", {
      ...input(repo),
      budget: { max_runtime_minutes: 1 },
    });

    const ctx = await started.promise;
    await c.send("alice", task.id, "continue", "user");
    // The deadline passes before its timer runs.
    vi.setSystemTime(Date.now() + 61_000);

    assert.throws(
      () => ctx.execution?.nextRoot(),
      (error) =>
        error instanceof RunError && error.code === "runtime_budget_exhausted",
    );

    const saved = store.get(task.id, "alice");
    assert.equal(saved.turn, 1);

    assert.deepEqual(
      saved.queue.map((m) => m.message),
      ["continue"],
    );
  } finally {
    vi.useRealTimers();
    finish.resolve();
    await c.close();
  }
});

test.each(["running", "published", "published past its budget"])(
  "a restart ends a %s turn at once",
  async (state) => {
    const worker = Object.assign(new TestProvider(), {
      retainsExecution: true as const,
    });

    const { c, store, repo } = await setup(worker, 1);
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    const run = vi.spyOn(worker, "run");
    const started = Date.now() - 5000;
    const before = store.get(task.id, "alice");
    const spent = state === "published past its budget";

    // The service stopped during a turn, and its worker exited with it.
    store.save({
      ...before,
      status: "running",
      turn: 2,
      run_started_at: new Date(started).toISOString(),
      ...(state !== "running" && {
        root_finished_at: new Date(started + 2000).toISOString(),
      }),
      ...(spent && {
        budget: { ...before.budget, max_runtime_minutes: 1 },
        runtime_ms: 59_000,
      }),
      queue: [
        { id: "later", message: "later", from: "parent", delivery: "queue" },
      ],
    });

    await c.recover();
    const recovered = store.get(task.id, "alice");
    assert.equal(recovered.root_finished_at, undefined);

    if (state !== "running") {
      // The turn is charged to its published reply.
      const charged = (spent ? 59_000 : before.runtime_ms) + 2000;
      assert.equal(recovered.runtime_ms, charged);
    }

    if (spent) {
      // The charge spends the budget, so the queue waits.
      assert.equal(recovered.status, "completed");
      assert.equal(recovered.queue_paused, true);
      assert.equal(run.mock.calls.length, 0);

      return;
    }

    if (state === "published") {
      // The completed turn's queue goes on.
      await until(() => run.mock.calls.length === 1);
      await until(() => store.get(task.id, "alice").status === "completed");
      assert.equal(store.messages.delivered(task.id).at(-1)?.message, "later");

      return;
    }

    const saved = store.get(task.id, "alice");
    assert.equal(saved.status, "interrupted");
    assert.equal(saved.error, "Service restarted; send a message to continue.");
    assert.equal(saved.queue_paused, true);

    assert.deepEqual(
      saved.queue.map((m) => m.message),
      ["later"],
    );

    assert.equal(run.mock.calls.length, 0);
  },
);
