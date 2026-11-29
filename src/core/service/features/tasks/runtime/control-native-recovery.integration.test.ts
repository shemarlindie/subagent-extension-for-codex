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

    const worker = Object.assign(provider, {
      recover: vi.fn(async () => ({ reply: "recovered" })),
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

    const restart = () =>
      new Control(new Store(db), c.workspaces, c.providers, 1);

    const resumed = restart();

    try {
      await resumed.recover();
      assert.equal(run.mock.calls.length, 1);
      assert.throws(() => resumed.resumeQueue("alice", task.id), /Resolve/);
      const args = { task_id: task.id, message_id: first.message_id, resend };

      for (const choice of [false, true]) {
        await assert.rejects(
          callTool(
            resumed,
            "alice",
            "app_resolve_steer_delivery",
            { ...args, resend: choice },
            "parent",
          ),
          /user interface/,
        );
      }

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

test("reattached work reserves its slot and finalizes once with the original turn", async () => {
  const hold = Promise.withResolvers<void>();

  const recover = vi.fn(async (ctx: RunContext) => {
    ctx.execution?.active();
    await hold.promise;

    return { reply: "original" };
  });

  const provider = Object.assign(new TestProvider(), { recover });
  const { c, store, repo } = await setup(provider, 0);
  const task = await c.start("alice", input(repo));
  const queued = await c.start("alice", input(repo));

  Object.assign(task, {
    status: "running",
    turn: 1,
    run_started_at: new Date().toISOString(),
    execution: {
      turn: 1,
      owner: c.sessionOwner(task.provider),
      sent_before: 0,
      deadline: null,
      state: { tracked: "native" },
    },
  });

  store.save(task);
  c.concurrency = 1;
  await c.recover();
  assert.equal(store.get(queued.id, "alice").status, "queued");
  assert.ok(c.active.has(task.id));
  hold.resolve();
  await until(() => store.get(queued.id, "alice").status === "completed");
  assert.equal(recover.mock.calls.length, 1);
  assert.equal(eventData(store, task.id, "task.turn_ended").length, 1);
  assert.equal(store.get(task.id, "alice").turn, 1);
});

test.each(["ordinary", "/compact"])(
  "transient validation holds %s until explicit retry",
  async (message) => {
    const worker = Object.assign(new TestProvider(), { recover: vi.fn() });
    const { c, store, repo } = await setup(worker, 1);
    const task = await c.start("alice", input(repo));
    await until(() => store.get(task.id, "alice").status === "completed");
    const session = store.get(task.id, "alice").session_id;

    const validate = vi
      .spyOn(worker.taskPolicy, "validateSession")
      .mockRejectedValueOnce(
        new RunError("session_busy", "Close the other client."),
      );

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
      validate.mockRestore();
    }
  },
);

test("a rejected native start leaves the input for the next follow-up", async () => {
  const worker = Object.assign(new TestProvider(), { recover: vi.fn() });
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
