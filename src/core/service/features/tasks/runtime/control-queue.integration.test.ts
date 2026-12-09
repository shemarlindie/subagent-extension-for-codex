import assert from "node:assert/strict";

import { test, vi } from "vitest";

import { SendRejectedError } from "../../../../shared/tasks/conversation/send-errors.ts";
import { WAITING_MESSAGE_LIMIT } from "../../../../shared/tasks/conversation/waiting-limit.ts";
import { callTool } from "../../../platform/server/tools.ts";
import type { RunContext } from "../../providers/types.ts";
import {
  eventData,
  input,
  PromptRecorder,
  setup,
  TestProvider,
  until,
} from "./control-test-harness.ts";
import { TurnCheckpoints } from "./turn-checkpoints-test-harness.ts";

test("a queued message waits for its own turn, which follows at once", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);

  const t = await c.start("alice", input(repo));
  await checkpoints.ready();

  const sent = await c.send("alice", t.id, "Then write the docs", "parent", {
    delivery: "queue",
  });

  assert.equal(sent.state, "queued");
  // Queued messages have no event until their turn starts.
  assert.deepEqual(eventData(store, t.id, "task.instruction"), []);

  assert.deepEqual(eventData(store, t.id, "task.queue_changed"), [
    {
      queue: [
        {
          message_id: sent.message_id,
          message: "Then write the docs",
          from: "parent",
        },
      ],
      paused: false,
    },
  ]);

  checkpoints.release();
  await until(() => store.get(t.id, "alice").turn === 2);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.deepEqual(recorder.prompts.slice(1), ["Then write the docs"]);

  // The task never showed as completed between the turns.
  const types = store
    .events(t.id, "alice")
    .map((e) => e.type)
    .filter((type) =>
      ["task.turn_ended", "task.completed", "task.started"].includes(type),
    );

  assert.deepEqual(types, [
    "task.started",
    "task.turn_ended",
    "task.started",
    "task.turn_ended",
    "task.completed",
  ]);

  assert.deepEqual(
    eventData(store, t.id, "task.turn_ended").map((d) => [d.turn, d.outcome]),
    [
      [1, "completed"],
      [2, "completed"],
    ],
  );

  assert.deepEqual(eventData(store, t.id, "task.instruction"), [
    {
      message_id: sent.message_id,
      message: "Then write the docs",
      from: "parent",
      delivery: "queue",
    },
  ]);

  // On an idle task, a queued message starts the next turn.
  const idle = await c.send("alice", t.id, "Last bit", "user", {
    delivery: "queue",
  });

  assert.equal(idle.state, "started");
  await until(() => store.get(t.id, "alice").turn === 3);
  await c.close();
});

test("a steer the turn ends without taking starts the next turn from the front of the queue", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  const steer = await c.send("alice", t.id, "Late thought", "user");
  assert.equal(steer.state, "pending_steer");

  const queued = await c.send("alice", t.id, "Afterwards", "user", {
    delivery: "queue",
  });

  checkpoints.release();
  await until(() => store.get(t.id, "alice").turn === 3);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.deepEqual(recorder.prompts.slice(1), ["Late thought", "Afterwards"]);
  // The steer was recorded once, when it was sent.

  assert.deepEqual(
    eventData(store, t.id, "task.instruction").map((d) => [
      d.message_id,
      d.delivery,
    ]),
    [
      [steer.message_id, "steer"],
      [queued.message_id, "queue"],
    ],
  );

  assert.deepEqual(eventData(store, t.id, "task.steer_taken"), []);
  await c.close();
});

test("an interrupt with pending steers sends them at once as one new turn", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  await c.send("alice", t.id, "First thought", "user");
  await c.send("alice", t.id, "Later", "user", { delivery: "queue" });

  const sent = await c.send("alice", t.id, "Stop and do this", "parent", {
    delivery: "interrupt",
  });

  assert.equal(sent.state, "started");
  await until(() => store.get(t.id, "alice").turn === 3);
  await until(() => store.get(t.id, "alice").status === "completed");

  assert.deepEqual(recorder.prompts.slice(1), [
    "First thought\n\nStop and do this",
    "Later",
  ]);

  assert.deepEqual(
    eventData(store, t.id, "task.turn_ended").map((d) => d.outcome),
    ["interrupted", "completed", "completed"],
  );

  assert.equal(store.get(t.id, "alice").queue_paused, undefined);
  await c.close();
});

test("an interrupt with a command runs the pending steers first, then the command in a turn of its own", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  await c.send("alice", t.id, "First thought", "user");
  await c.send("alice", t.id, "/compact", "user", { delivery: "interrupt" });
  await until(() => store.get(t.id, "alice").turn === 3);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.deepEqual(recorder.prompts.slice(1), ["First thought", "/compact"]);
  await c.close();
});

test("commands sent during a turn wait at the front of the queue in the order sent", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  await c.send("alice", t.id, "Afterwards", "user", { delivery: "queue" });
  await c.send("alice", t.id, "/compact", "user");
  await c.send("alice", t.id, "/context", "user");

  assert.deepEqual(
    store.get(t.id, "alice").queue.map((m) => m.message),
    ["/compact", "/context", "Afterwards"],
  );

  checkpoints.release();
  await c.close();
});

test("commands sent or steered while a task waits to start run as turns of their own", async () => {
  const recorder = new PromptRecorder();
  // No concurrency, so the task waits to start.
  const { c, store, repo } = await setup(recorder, 0);
  const t = await c.start("alice", input(repo));
  const sent = await c.send("alice", t.id, "/compact", "user");
  await c.send("alice", t.id, "Also check the tests", "user");

  const usage = await c.send("alice", t.id, "/usage", "user", {
    delivery: "queue",
  });

  c.steerQueued("alice", t.id, usage.message_id);
  assert.equal(sent.state, "queued");
  c.concurrency = 1;
  void c.schedule();
  await until(() => store.get(t.id, "alice").turn === 3);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.match(recorder.prompts[0] ?? "", /Also check the tests$/);
  assert.deepEqual(recorder.prompts.slice(1), ["/compact", "/usage"]);
  await c.close();
});

test("a plain interrupt pauses the queue, keeping pending steers at its front, until resumed or a message is sent", async () => {
  const checkpoints = new TurnCheckpoints(1, 5);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  await c.send("alice", t.id, "Pending", "user");
  await c.send("alice", t.id, "Queued", "user", { delivery: "queue" });
  await c.interrupt("alice", t.id);
  const paused = store.get(t.id, "alice");
  assert.equal(paused.status, "interrupted");
  assert.equal(paused.queue_paused, true);

  assert.deepEqual(
    paused.queue.map((m) => m.message),
    ["Pending", "Queued"],
  );

  assert.deepEqual(eventData(store, t.id, "task.queue_changed").at(-1), {
    queue: paused.queue.map((m) => ({
      message_id: m.id,
      message: m.message,
      from: "user",
    })),
    paused: true,
  });

  // The next message sent resumes the queue, which follows it.
  await c.send("alice", t.id, "New idea", "user");
  await until(() => store.get(t.id, "alice").turn === 4);
  await until(() => store.get(t.id, "alice").status === "completed");

  assert.deepEqual(recorder.prompts.slice(1), [
    "New idea",
    "Pending",
    "Queued",
  ]);

  // Resume starts the next queued message on an idle task.
  await c.send("alice", t.id, "[late] once more", "user");
  await checkpoints.ready(5);
  await c.send("alice", t.id, "Kept", "user", { delivery: "queue" });
  await c.interrupt("alice", t.id);
  assert.equal(store.get(t.id, "alice").queue_paused, true);
  c.resumeQueue("alice", t.id);
  await until(() => store.get(t.id, "alice").turn === 6);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.equal(recorder.prompts.at(-1), "Kept");
  await c.close();
});

test("a running task keeps the service from idling, and a paused queue doesn't", async () => {
  const checkpoints = new TurnCheckpoints(1);

  const { c, store, repo } = await setup(
    new TestProvider({ beforeReply: checkpoints.beforeReply }),
  );

  const t = await c.start("alice", input(repo));
  await checkpoints.ready();
  assert.equal(c.idle(), false);

  // An interrupted task's paused queue waits for a person, so it holds nothing.
  await c.send("alice", t.id, "Later", "user", { delivery: "queue" });
  await c.interrupt("alice", t.id);
  assert.equal(store.get(t.id, "alice").queue_paused, true);
  await until(() => c.idle());
  await c.close();
});

test("queued messages can be reordered behind the steers the worker already has", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo, "[late]"));
  await checkpoints.ready();
  await c.send("alice", t.id, "Pending", "user");

  const [a, , last] = [
    await c.send("alice", t.id, "A", "user", { delivery: "queue" }),
    await c.send("alice", t.id, "B", "user", { delivery: "queue" }),
    await c.send("alice", t.id, "C", "user", { delivery: "queue" }),
  ];

  await c.interrupt("alice", t.id);
  const order = () => store.get(t.id, "alice").queue.map((m) => m.message);
  assert.deepEqual(order(), ["Pending", "A", "B", "C"]);

  // Nothing moves ahead of the left-over steer, and indexes clamp.
  c.moveQueued("alice", t.id, last.message_id, 0);
  assert.deepEqual(order(), ["Pending", "C", "A", "B"]);
  c.moveQueued("alice", t.id, a.message_id, 99);
  assert.deepEqual(order(), ["Pending", "C", "B", "A"]);

  const changed = eventData(store, t.id, "task.queue_changed").at(-1) as {
    queue: { message: string }[];
  };

  assert.deepEqual(
    changed.queue.map((m) => m.message),
    ["Pending", "C", "B", "A"],
  );

  const [pending] = store.get(t.id, "alice").queue;
  assert.ok(pending);

  assert.throws(
    () => c.moveQueued("alice", t.id, pending.id, 2),
    /stays at the front/,
  );

  assert.throws(
    () => c.moveQueued("alice", t.id, "msg_gone", 0),
    /no longer queued/,
  );

  c.resumeQueue("alice", t.id);
  await until(() => store.get(t.id, "alice").turn === 5);
  await until(() => store.get(t.id, "alice").status === "completed");
  assert.deepEqual(recorder.prompts.slice(1), ["Pending", "C", "B", "A"]);
  await c.close();
});

test("a failed steer leaves the queued message available to its running task", async () => {
  const checkpoint = new TurnCheckpoints(1);

  const { c, store, repo } = await setup(
    new PromptRecorder({ beforeReply: checkpoint.beforeReply }),
  );

  const task = await c.start("alice", input(repo));

  try {
    await checkpoint.ready();

    const sent = await c.send("alice", task.id, "Follow up", "user", {
      delivery: "queue",
    });

    store.database.client.exec(`
      CREATE TEMP TRIGGER fail_queue_event BEFORE INSERT ON events
      WHEN NEW.type = 'task.queue_changed' BEGIN SELECT RAISE(ABORT, 'queue write failed'); END
    `);

    assert.throws(
      () => c.steerQueued("alice", task.id, sent.message_id),
      /queue write failed/,
    );

    assert.equal(store.get(task.id, "alice").queue[0]?.id, sent.message_id);

    store.database.client.exec("DROP TRIGGER fail_queue_event");
    const retried = c.steerQueued("alice", task.id, sent.message_id);
    assert.equal(retried.pending_steers[0]?.id, sent.message_id);
  } finally {
    checkpoint.release();
  }
});

test.each([true, false])(
  "steering a queued message preserves its identity and other queue order when the provider accepts it: %s",
  async (accepted) => {
    const provider = new PromptRecorder();
    const run = provider.run.bind(provider);
    let context: RunContext | undefined;
    let finish!: () => void;

    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });

    const delivered: { id: string; text: string }[] = [];

    provider.run = async (ctx, prompt) => {
      if (!context) {
        context = ctx;

        ctx.acceptSteers((steer) => {
          delivered.push(steer);

          return accepted;
        });

        await finished;
      }

      return run(ctx, prompt);
    };

    const { c, store, repo } = await setup(provider);

    try {
      const task = await c.start("alice", input(repo));
      await until(() => !!context);

      const first = await c.send("alice", task.id, "First", "user", {
        delivery: "queue",
      });

      const selected = await c.send(
        "alice",
        task.id,
        "Keep this exact text",
        "parent",
        { delivery: "queue" },
      );

      const last = await c.send("alice", task.id, "Last", "user", {
        delivery: "queue",
      });

      c.steerQueued("alice", task.id, selected.message_id);

      assert.deepEqual(delivered, [
        { id: selected.message_id, text: "Keep this exact text" },
      ]);

      const updated = store.get(task.id, "alice");

      assert.deepEqual(
        updated.queue.map((message) => message.id),
        accepted
          ? [first.message_id, last.message_id]
          : [selected.message_id, first.message_id, last.message_id],
      );

      assert.deepEqual(eventData(store, task.id, "task.instruction"), [
        {
          message_id: selected.message_id,
          message: "Keep this exact text",
          from: "parent",
          delivery: "steer",
        },
      ]);

      if (accepted) {
        assert.deepEqual(updated.pending_steers, [
          {
            id: selected.message_id,
            message: "Keep this exact text",
            from: "parent",
          },
        ]);

        assert.ok(context);
        context.steerTaken(selected.message_id);

        assert.equal(
          store.messages.list(task.id).at(-1)?.id,
          selected.message_id,
        );
      } else {
        assert.deepEqual(updated.pending_steers, []);

        assert.deepEqual(updated.queue[0], {
          id: selected.message_id,
          message: "Keep this exact text",
          from: "parent",
          delivery: "steer",
          recorded: true,
        });

        assert.throws(() =>
          c.steerQueued("alice", task.id, selected.message_id),
        );
      }

      finish();
      await until(() => store.get(task.id, "alice").status === "completed");

      assert.deepEqual(
        provider.prompts.slice(1),
        accepted
          ? ["First", "Last"]
          : ["Keep this exact text", "First", "Last"],
      );

      assert.deepEqual(store.get(task.id, "alice").queue, []);

      assert.equal(
        eventData(store, task.id, "task.instruction").filter(
          (event) => event.message_id === selected.message_id,
        ).length,
        1,
      );
    } finally {
      finish();
      await c.close();
    }
  },
);

test("queued steering before provider startup adds the original message to the first turn instructions", async () => {
  const { c, store, repo } = await setup(new TestProvider(), 0);

  try {
    const task = await c.start("alice", input(repo));
    assert.equal(store.get(task.id, "alice").status, "queued");

    const queued = await c.send(
      "alice",
      task.id,
      "Include this in the prompt",
      "parent",
      { delivery: "queue" },
    );

    const paused = store.get(task.id, "alice");
    paused.queue_paused = true;
    store.save(paused);
    c.steerQueued("alice", task.id, queued.message_id);
    const updated = store.get(task.id, "alice");
    assert.deepEqual(updated.queue, []);
    assert.equal(updated.queue_paused, undefined);
    assert.deepEqual(updated.pending_steers, []);

    assert.deepEqual(store.messages.list(task.id), [
      {
        id: queued.message_id,
        message: "Include this in the prompt",
        from: "parent",
      },
    ]);

    assert.deepEqual(eventData(store, task.id, "task.instruction"), [
      {
        message_id: queued.message_id,
        message: "Include this in the prompt",
        from: "parent",
        delivery: "steer",
      },
    ]);
  } finally {
    await c.close();
  }
});

test("queued steering rejects idle tasks and input requests without removing the message", async () => {
  const { c, store, repo } = await setup();

  try {
    const task = await c.start("alice", input(repo, "[input]"));
    await until(() => !!store.get(task.id, "alice").pending_input);

    const queued = await c.send("alice", task.id, "Later", "user", {
      delivery: "queue",
    });

    assert.equal(queued.state, "queued");
    assert.deepEqual(store.get(task.id, "alice").pending_steers, []);

    assert.throws(
      () => c.steerQueued("alice", task.id, queued.message_id),
      /waiting for input/,
    );

    assert.equal(store.get(task.id, "alice").queue[0]?.id, queued.message_id);
    await c.interrupt("alice", task.id);
    assert.throws(() => c.steerQueued("alice", task.id, queued.message_id));
    assert.equal(store.get(task.id, "alice").queue[0]?.id, queued.message_id);
    assert.deepEqual(eventData(store, task.id, "task.instruction"), []);
  } finally {
    await c.close();
  }
});

test("a restart mid-turn moves pending steers to the front of a paused queue", async () => {
  const { c, store, repo } = await setup();
  c.stopped = true;

  try {
    const t = await c.start("alice", input(repo));
    t.status = "running";
    t.turn = 1;

    t.pending_steers = [
      { id: "msg_pending", message: "Lost in the SDK", from: "user" },
    ];

    t.queue = [
      {
        id: "msg_queued",
        message: "Queued",
        from: "parent",
        delivery: "queue",
      },
    ];

    store.save(t);
    await c.recover();
    const recovered = store.get(t.id, "alice");
    assert.equal(recovered.status, "interrupted");
    assert.equal(recovered.queue_paused, true);
    assert.deepEqual(recovered.pending_steers, []);

    assert.deepEqual(
      recovered.queue.map((m) => [m.id, m.recorded ?? false]),
      [
        ["msg_pending", true],
        ["msg_queued", false],
      ],
    );

    assert.deepEqual(eventData(store, t.id, "task.queue_changed").at(-1), {
      queue: [
        { message_id: "msg_pending", message: "Lost in the SDK", from: "user" },
        { message_id: "msg_queued", message: "Queued", from: "parent" },
      ],
      paused: true,
    });
  } finally {
    await c.close();
  }
});

test("a busy task refuses new waiting messages past the limit, and only those", async () => {
  const checkpoints = new TurnCheckpoints(1, 2);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo));
  await checkpoints.ready();

  await c.send("alice", t.id, "Steer", "user");

  const queue = (message: string) =>
    c.send("alice", t.id, message, "parent", { delivery: "queue" });

  const first = await queue("First");

  for (let i = 2; i < WAITING_MESSAGE_LIMIT; i++) await queue(`Queued ${i}`);

  const events = () => store.events(t.id, "alice").length;
  const before = events();

  for (const from of ["user", "parent"] as const) {
    for (const delivery of ["steer", "queue"] as const) {
      await assert.rejects(
        c.send("alice", t.id, "One more", from, {
          delivery,
          request_id: `${from}-${delivery}`,
        }),
        // A rejection confirms that no receipt was stored.
        (error) =>
          error instanceof SendRejectedError &&
          /at most 10 waiting messages/.test(error.message),
      );
    }
  }

  assert.equal(events(), before);

  // Restoring a removed message past the limit changes nothing.
  c.removeQueued("alice", t.id, first.message_id, "user");
  await queue("Replacement");
  const full = store.get(t.id, "alice").queue;

  assert.throws(
    () =>
      c.restoreQueued("alice", t.id, [
        { message_id: first.message_id, index: 0 },
      ]),
    /at most 10 waiting messages/,
  );

  assert.deepEqual(store.get(t.id, "alice").queue, full);

  // The pending steer moves into the full queue.
  await c.interrupt("alice", t.id);
  assert.equal(store.get(t.id, "alice").queue.length, WAITING_MESSAGE_LIMIT);

  // Sends to an idle task and interrupts start a turn with their message.
  const followUp = await c.send("alice", t.id, "Follow up", "user");
  assert.equal(followUp.state, "started");
  await checkpoints.ready(2);

  const interrupt = await c.send("alice", t.id, "Now", "parent", {
    delivery: "interrupt",
  });

  assert.equal(interrupt.state, "started");
  await c.close();
});

test("undo keeps only the latest removed messages", async () => {
  const checkpoints = new TurnCheckpoints(1);
  const recorder = new PromptRecorder({ beforeReply: checkpoints.beforeReply });
  const { c, store, repo } = await setup(recorder);
  const t = await c.start("alice", input(repo));
  await checkpoints.ready();

  const queue = (message: string) =>
    c.send("alice", t.id, message, "user", { delivery: "queue" });

  const oldest = await queue("Oldest");

  for (let i = 1; i < WAITING_MESSAGE_LIMIT; i++) await queue(`Queued ${i}`);

  c.clearQueue("alice", t.id);
  const newest = await queue("Newest");
  c.removeQueued("alice", t.id, newest.message_id, "user");

  const removed = () =>
    store.get(t.id, "alice").removed_queue?.map((m) => m.message);

  const kept = Array.from(
    { length: WAITING_MESSAGE_LIMIT - 1 },
    (_, i) => `Queued ${i + 1}`,
  );

  assert.deepEqual(removed(), [...kept, "Newest"]);

  // The oldest removal is gone, so undoing it changes nothing.
  c.restoreQueued("alice", t.id, [{ message_id: oldest.message_id, index: 0 }]);
  assert.deepEqual(store.get(t.id, "alice").queue, []);

  c.restoreQueued("alice", t.id, [{ message_id: newest.message_id, index: 0 }]);

  assert.deepEqual(
    store.get(t.id, "alice").queue.map((m) => m.id),
    [newest.message_id],
  );

  assert.deepEqual(removed(), kept);

  await c.close();
});

test("archiving with stop ends the turn and discards waiting messages, without resending an uncertain steer", async () => {
  const worker = Object.assign(new TestProvider(), {
    retainsExecution: true as const,
  });

  const ready = Promise.withResolvers<void>();

  vi.spyOn(worker, "run").mockImplementationOnce(async (ctx, prompt) => {
    const { execution } = ctx;
    assert.ok(execution);

    ctx.acceptSteers((steer) => {
      execution.submitting(steer.id);

      return true;
    });

    ready.resolve();

    await new Promise((resolve) =>
      ctx.signal.addEventListener("abort", resolve, { once: true }),
    );

    return { reply: prompt };
  });

  const { c, repo, store } = await setup(worker);
  const t = await c.start("alice", input(repo));
  await ready.promise;
  const steer = await c.send("alice", t.id, "Steer", "user");
  await c.send("alice", t.id, "Later", "user", { delivery: "queue" });

  const archive = (stop: boolean) =>
    callTool(
      c,
      "alice",
      "app_set_tasks_archived",
      { task_ids: [t.id], archived: true, stop },
      "user",
    );

  assert.deepEqual(await archive(false), { task_ids: [], skipped: [t.id] });
  assert.deepEqual(await archive(true), { task_ids: [t.id], skipped: [] });

  const archived = store.find(t.id, "alice", "only");
  assert.equal(archived?.status, "interrupted");
  assert.deepEqual(archived.queue, []);
  assert.equal(archived.steer_decisions?.[steer.message_id]?.resend, false);
});
