import assert from "node:assert/strict";

import { test, vi, type TestContext } from "vitest";

import { type Event } from "../../../../shared/events/types.ts";
import {
  EVENT_TAIL_SIZE,
  windowActivity,
  windowTurnActivity,
} from "../../../../shared/tasks/activity/activity-tail.ts";
import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { ActivityPages } from "./activity-pages.ts";
import type { ReadWork } from "./read-metrics.ts";
import { Store } from "./store.ts";

function fixture(t: TestContext, provider = "claude") {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());

  const task: Task = {
    ...startSchema.parse({
      provider,
      repository: "/repo",
      description: "Activity",
    }),
    title: "Activity",
    id: "activity",
    owner: "alice",
    status: "running",
    created_at: "now",
    updated_at: "now",
    created_by: "user",
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
  };

  store.save(task);

  // Every third event is a tool call, so the tally has both kinds to count.
  let written = 0;

  /** Writes events one second apart when given a native start time. */
  const write = (count: number, from?: number) => {
    for (let i = 0; i < count; i++) {
      const n = written++;

      const occurredAt =
        from === undefined
          ? undefined
          : new Date(from + i * 1000).toISOString();

      if (n % 3 === 0) {
        store.event(task, "tool.started", { name: "Bash" }, occurredAt);
      } else {
        store.event(
          task,
          "agent.message",
          { role: "assistant", text: "Activity page message" },
          occurredAt,
        );
      }
    }
  };

  return { store, task, write };
}

/** Every event of a task, read a page at a time. */
function everything(store: Store, id: string) {
  const all: Event[] = [];

  for (let after = 0; ;) {
    const page = store.taskEvents(id, after);
    const last = page.at(-1);
    if (!last) return all;

    all.push(...page);
    after = last.id;
  }
}

test("a page is the newest window and the tally of the rest", (t) => {
  const { store, task, write } = fixture(t);
  write(EVENT_TAIL_SIZE + 250);

  const page = new ActivityPages(store).page(task, 0);
  const log = everything(store, task.id);

  assert.deepEqual(page, windowActivity(log));
  assert.equal(page.events.length, EVENT_TAIL_SIZE);
  assert.equal(page.dropped?.count, 250);
});

test("a poll returns only the events after its cursor and extends the tally", (t) => {
  const { store, task, write } = fixture(t);
  write(EVENT_TAIL_SIZE + 10);

  const pages = new ActivityPages(store);
  const first = pages.page(task, 0);
  const cursor = first.events.at(-1)?.id;
  assert.ok(cursor);

  write(1200);

  const next = pages.page(task, cursor);
  const log = everything(store, task.id);

  assert.deepEqual(next, windowActivity(log, cursor));
  assert.equal(next.events.length, EVENT_TAIL_SIZE);
});

test("a poll with nothing new does not count the history again", (t) => {
  const { store, task, write } = fixture(t);
  write(EVENT_TAIL_SIZE + 500);

  const pages = new ActivityPages(store);
  const first = pages.page(task, 0);
  const cursor = first.events.at(-1)?.id;
  assert.ok(cursor);
  const read = vi.spyOn(store, "taskEvents");

  const again = pages.page(task, cursor);

  // One probe for events past the tally, and one read of the window.
  assert.equal(read.mock.calls.length, 2);
  assert.deepEqual(again.dropped, first.dropped);
  assert.deepEqual(again.events, []);
});

test("a turn reads from the previous turn's close through its own close", (t) => {
  const { store, task, write } = fixture(t);

  write(5);
  endTurn(store, task, 1);
  write(EVENT_TAIL_SIZE + 30);
  endTurn(store, task, 2);
  write(4);
  endTurn(store, task, 3);
  write(3);

  const pages = new ActivityPages(store);
  const log = everything(store, task.id);
  const second = pages.turn(task, 2);

  assert.deepEqual(second, windowTurnActivity(log, 2));
  assert.equal(second.events.length, EVENT_TAIL_SIZE);
  assert.equal(second.dropped?.count, 33);
  assert.equal(second.events.at(-1)?.type, "task.completed");

  assert.deepEqual(pages.turn(task, 1), windowTurnActivity(log, 1));
  assert.equal(pages.turn(task, 1).events.length, 8);
  assert.equal(pages.turn(task, 3).events.length, 7);
  assert.equal(pages.turn(task, 3).dropped, undefined);

  // A turn that has not ended runs to the newest event.
  assert.deepEqual(pages.turn(task, 4), windowTurnActivity(log, 4));
  assert.equal(pages.turn(task, 4).events.length, 3);
});

/** Ends a turn as the service does, with queue changes before its status. */
function endTurn(store: Store, task: Task, turn: number) {
  store.event(task, "task.turn_ended", {
    turn,
    outcome: "completed",
    runtime_ms: 1,
    cost_usd: 0,
  });

  store.event(task, "agent.content", { role: "user", content: [] });
  store.event(task, "task.completed", {});
}

const hour = 3_600_000;
const day = 24 * hour;

test("a Codex poll tallies a late event that happened before its window", (t) => {
  const { store, task, write } = fixture(t, "codex");
  write(EVENT_TAIL_SIZE + 50, day);

  const pages = new ActivityPages(store);
  const first = pages.page(task, 0);
  assert.deepEqual(first, windowActivity(everything(store, task.id), 0, true));

  write(1, 0);

  const next = pages.page(task, first.next_cursor ?? 0);
  const log = everything(store, task.id);

  assert.deepEqual(next, windowActivity(log, first.next_cursor, true));
  assert.deepEqual(next.events, []);
  assert.equal(next.next_cursor, log.at(-1)?.id);
  assert.equal(next.dropped?.count, 51);

  const measure = store.reads.measure.bind(store.reads);
  const works: ReadWork[] = [];

  vi.spyOn(store.reads, "measure").mockImplementation((operation, run) =>
    measure(operation, (work) => {
      works.push(work);

      return run(work);
    }),
  );

  const again = pages.page(task, next.next_cursor ?? 0);

  const counted = works.map((work) => work.tally_rows);

  assert.deepEqual(again, next);
  assert.deepEqual(counted, [0]);
});

test("a Codex poll returns a late event inside its window and tallies the one it displaces", (t) => {
  const { store, task, write } = fixture(t, "codex");
  write(EVENT_TAIL_SIZE + 50, day);

  const pages = new ActivityPages(store);
  const first = pages.page(task, 0);

  // Insert between the first two visible events.
  write(1, day + 50 * 1000 + 500);

  const next = pages.page(task, first.next_cursor ?? 0);
  const log = everything(store, task.id);
  const late = log.at(-1);

  assert.deepEqual(next, windowActivity(log, first.next_cursor, true));
  assert.deepEqual(next.events, [late]);
  assert.equal(next.dropped?.count, 51);
});

test("a Codex turn keeps its delivery bounds and windows by occurrence", (t) => {
  const { store, task, write } = fixture(t, "codex");

  write(5, day);
  endTurn(store, task, 1);
  write(EVENT_TAIL_SIZE + 30, 2 * day);
  // Late events from the turn: one before its window, one inside it.
  write(1, 2 * day - hour);
  write(1, 2 * day + 100 * 1000 + 500);
  endTurn(store, task, 2);
  write(3, 3 * day);

  const pages = new ActivityPages(store);
  const log = everything(store, task.id);
  const second = pages.turn(task, 2);

  assert.deepEqual(second, windowTurnActivity(log, 2, true));
  assert.equal(second.events.length, EVENT_TAIL_SIZE);
  // The closing status uses its receipt time.
  assert.equal(second.events.at(-1)?.type, "task.completed");
  assert.equal(second.dropped?.count, 35);
  assert.deepEqual(pages.turn(task, 3), windowTurnActivity(log, 3, true));
});

test("late child activity stays in its original root window after a follow-up starts", (t) => {
  const { store, task } = fixture(t, "codex");
  endTurn(store, task, 1);
  store.event(task, "task.started", { turn: 2 });

  const child = store.event(task, "agent.message", {
    role: "assistant",
    text: "late child",
    service_turn: 1,
  });

  const pages = new ActivityPages(store);
  const log = everything(store, task.id);

  for (const turn of [1, 2]) {
    const page = pages.turn(task, turn);
    assert.deepEqual(page, windowTurnActivity(log, turn, true));

    assert.equal(
      page.events.some((e) => e.id === child.id),
      turn === 1,
    );
  }
});
