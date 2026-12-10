import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SQLInputValue } from "node:sqlite";

import { expect, test, vi } from "vitest";

import { type Event } from "../../../../shared/events/types.ts";
import { startSchema, type Task } from "../../../../shared/tasks/model.ts";
import { useIncrementalVacuum } from "../../../platform/database/database.ts";
import * as logging from "../../../platform/logging/logger.ts";
import { Store } from "./store.ts";
import { encodeTask } from "./stored.ts";

function deletionFixture() {
  const store = new Store(":memory:");

  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Delete",
    }),
    title: "Delete",
    id: "delete",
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
  };

  for (const id of [task.id, `${task.id}_1`, "unrelated"]) {
    const current = { ...task, id };
    store.save(current);
    store.event(current, "task.completed", {});
  }

  const snapshot = () =>
    Object.fromEntries(
      ["tasks", "events"].map((table) => [
        table,
        store.database.client
          .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
          .all(),
      ]),
    );

  return { store, task, snapshot };
}

test("task deletion removes events and preserves other tasks, including matching prefixes", (t) => {
  const { store, task, snapshot } = deletionFixture();
  t.onTestFinished(() => store.close());
  const before = snapshot();
  assert.throws(() => store.delete(task.id, "bob"), /Task not found/);
  assert.deepEqual(snapshot(), before);

  store.delete(task.id, task.owner);
  assert.throws(() => store.get(task.id, task.owner), /Task not found/);
  const after = snapshot();

  for (const table of ["tasks", "events"]) {
    const rows = after[table];
    assert.ok(rows, table);
    assert.equal(rows.length, 2, table);
  }

  assert.equal(store.get(`${task.id}_1`, task.owner).id, `${task.id}_1`);
  assert.equal(store.events(`${task.id}_1`, task.owner).length, 1);
});

test("task deletion returns its pages once the database uses incremental vacuum", (t) => {
  const { store, task } = deletionFixture();
  t.onTestFinished(() => store.close());
  useIncrementalVacuum(store.database);
  store.eventOpaque(task, "claude.activity", { text: "x".repeat(500_000) });

  const pages = () =>
    store.database.client.prepare("PRAGMA page_count").get()?.page_count;

  const before = pages();

  store.delete(task.id, task.owner);
  assert.ok(Number(pages()) < Number(before));

  assert.equal(
    store.database.client.prepare("PRAGMA freelist_count").get()
      ?.freelist_count,
    0,
  );
});

test("task deletion leaves every record in place if deleting the task fails", (t) => {
  const { store, task, snapshot } = deletionFixture();
  t.onTestFinished(() => store.close());
  const before = snapshot();

  store.database.client.exec(
    "CREATE TRIGGER reject_task_delete BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT, 'delete failed'); END",
  );

  assert.throws(() => store.delete(task.id, task.owner), /delete failed/);
  assert.deepEqual(snapshot(), before);
  store.database.client.exec("DROP TRIGGER reject_task_delete");
  store.delete(task.id, task.owner);
  assert.throws(() => store.get(task.id, task.owner), /Task not found/);
});

test("task list searches follow renames and deletions, ignoring case in any script", (t) => {
  const { store, task } = deletionFixture();
  t.onTestFinished(() => store.close());
  store.delete(task.id, task.owner);
  store.delete(`${task.id}_1`, task.owner);
  store.delete("unrelated", task.owner);

  // A running task always lists, as the newest, so the rest are the matches.
  store.save({ ...task, id: "running", status: "running", created_at: "z" });

  const save = (id: string, title: string, description = "") => {
    const saved = { ...task, id, title, description };
    store.save(saved);

    return saved;
  };

  const matches = (search: string) =>
    store
      .taskList(task.owner, {}, [], { search })
      .ids.filter((id) => id !== "running")
      .sort();

  save("cafe", "Café crème brûlée");
  save("greek", "ΟΔΗΓΟΣ ταξιδιού");
  save("japanese", "Task", "日本語のタスク");
  const plain = save("plain", "Review the store");

  assert.deepEqual(matches("CAFÉ"), ["cafe"]);
  assert.deepEqual(matches("οδηγ"), ["greek"]);
  assert.deepEqual(matches("のタス"), ["japanese"]);
  assert.deepEqual(matches("japan"), ["japanese"]);
  assert.deepEqual(matches("lé"), ["cafe"]);

  store.save({ ...plain, title: "Merge the branch" });
  assert.deepEqual(matches("view"), []);
  assert.deepEqual(matches("merge"), ["plain"]);

  // A new task takes the deleted newest task's key.
  store.delete("cafe", task.owner);
  store.delete("plain", task.owner);
  save("later", "Café au lait");
  assert.deepEqual(matches("café"), ["later"]);
  assert.deepEqual(matches("merge"), []);
});

test("task list reads answer from the task list indexes without reading task rows", (t) => {
  const { store, task } = deletionFixture();
  t.onTestFinished(() => store.close());
  store.save({ ...task, id: "running", status: "running" });

  const { client } = store.database;
  const prepare = client.prepare.bind(client);
  const plans: string[] = [];

  // Records the plan of each query a read runs, with the query's arguments.
  vi.spyOn(client, "prepare").mockImplementation((sql) => {
    const statement = prepare(sql);
    if (!/^select/i.test(sql)) return statement;

    const explain = (args: SQLInputValue[]) => {
      for (const row of prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args)) {
        plans.push(String(row.detail));
      }
    };

    type Run = (...args: SQLInputValue[]) => unknown;

    const all = statement.all.bind(statement) as Run;
    const get = statement.get.bind(statement) as Run;

    statement.all = ((...args: SQLInputValue[]) => {
      explain(args);

      return all(...args);
    }) as typeof statement.all;

    statement.get = ((...args: SQLInputValue[]) => {
      explain(args);

      return get(...args);
    }) as typeof statement.get;

    return statement;
  });

  for (const search of ["", "delete"]) {
    store.taskList(task.owner, { archived: "exclude" }, [], { search });
  }

  // Pinned tasks are few, so their query may read rows.
  const rowReads = plans.filter(
    (detail) =>
      /\btasks\b/.test(detail) &&
      !/COVERING INDEX|INDEX tasks_pinned\b/.test(detail),
  );

  assert.ok(plans.length);
  assert.deepEqual(rowReads, []);
});

test("recent events return only the task's latest 200 in chronological order after owner checks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "task-recent-events-"));
  const store = new Store(join(dir, "tasks.sqlite"));

  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Review",
      worker_profile: "reviewer",
    }),
    title: "Review",
    id: "recent",
    owner: "alice",
    status: "running",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    created_by: "user",
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
  };

  try {
    store.save(task);
    const other = { ...task, id: "other" };
    store.save(other);
    assert.deepEqual(store.recentEvents(task.id, task.owner), []);
    const expected = [];

    for (let index = 0; index < 205; index++) {
      expected.push(
        store.event(task, "agent.message", {
          role: "assistant",
          text: String(index),
        }),
      );

      store.event(other, "agent.message", {
        role: "assistant",
        text: `unrelated ${index}`,
      });
    }

    assert.deepEqual(
      store.recentEvents(task.id, task.owner),
      expected.slice(-200),
    );

    assert.throws(() => store.recentEvents(task.id, "bob"), /Task not found/);

    assert.throws(
      () => store.recentEvents("missing", task.owner),
      /Task not found/,
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

function transactionFixture(t: { onTestFinished(fn: () => void): void }) {
  const store = new Store(":memory:");
  t.onTestFinished(() => store.close());

  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Transact",
    }),
    title: "Transact",
    id: "transact",
    owner: "alice",
    status: "queued",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    created_by: "user",
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 0,
    runtime_ms: 0,
  };

  store.save(task);
  const heard: string[] = [];
  store.bus.on("event", (e: Event) => heard.push(e.type));

  return { store, task, heard };
}

test("opaque provider events persist and notify with their raw payload", (t) => {
  const { store, task, heard } = transactionFixture(t);
  const payload = { subtype: "future_activity", nested: { retained: true } };
  let created: Event | undefined;

  store.transaction(() => {
    created = store.eventOpaque(task, "claude.activity", payload);
    assert.deepEqual(heard, []);
  });

  assert.equal(created?.view.kind, "opaque");
  assert.deepEqual(created?.data, payload);
  assert.deepEqual(heard, ["claude.activity"]);
  assert.deepEqual(store.events(task.id, task.owner), [created]);
});

test("a failed transaction leaves state and events unwritten, notifies nobody and restores updated_at", (t) => {
  const { store, task, heard } = transactionFixture(t);
  const updated = task.updated_at;

  assert.throws(
    () =>
      store.transaction(() => {
        task.status = "running";
        store.save(task);
        store.event(task, "task.started");
        throw new Error("write failed");
      }),
    /write failed/,
  );

  assert.equal(task.updated_at, updated);
  assert.equal(store.get(task.id, task.owner).status, "queued");
  assert.deepEqual(store.events(task.id, task.owner), []);
  assert.deepEqual(heard, []);
});

test("transactions reject nesting and asynchronous callbacks", (t) => {
  const { store, task, heard } = transactionFixture(t);

  assert.throws(
    () =>
      store.transaction(() => {
        store.event(task, "task.started");
        store.transaction(() => {});
      }),
    /already open/,
  );

  assert.throws(
    () =>
      store.transaction(async () => {
        store.event(task, "task.started");
      }),
    /must be synchronous/,
  );

  assert.deepEqual(store.events(task.id, task.owner), []);
  assert.deepEqual(heard, []);

  // The store is usable again after both.
  store.transaction(() => store.event(task, "task.started"));
  assert.deepEqual(heard, ["task.started"]);
});

test("parent updates stay pending until their request ends", (t) => {
  const { store, task } = transactionFixture(t);

  const pending = () =>
    store.database.client
      .prepare("SELECT event_id, request_id FROM task_pending_updates")
      .all()
      .map((row) => ({ ...row }));

  const request = {
    id: "q",
    tool: "AskUserQuestion",
    kind: "question" as const,
    input: {},
  };

  const reply = store.event(task, "agent.reply", { text: "Done", turn: 1 });
  store.event(task, "task.started");

  const asked = store.transaction(() => {
    task.pending_input = request;
    store.save(task);

    return store.event(task, "agent.input_required", { request });
  });

  const rows = [
    { event_id: reply.id, request_id: null },
    { event_id: asked.id, request_id: "q" },
  ];

  assert.deepEqual(pending(), rows);

  // A save that keeps the request keeps its row, and one without it clears it.
  store.save(task);
  assert.deepEqual(pending(), rows);
  delete task.pending_input;
  store.save(task);
  assert.deepEqual(pending(), rows.slice(0, 1));
});

test("a failed write outside a transaction commits nothing and leaves the store usable", (t) => {
  const { store, task, heard } = transactionFixture(t);
  const { client } = store.database;

  // A save whose request cleanup fails keeps its old state.
  client.exec(`CREATE TRIGGER fail BEFORE DELETE ON task_pending_updates
    BEGIN SELECT RAISE(ABORT, 'cleanup failed'); END`);

  store.transaction(() => {
    task.pending_input = { id: "q", tool: "Ask", kind: "question", input: {} };
    store.save(task);
    store.event(task, "agent.input_required", { request: task.pending_input });
  });

  const asked = task.updated_at;
  delete task.pending_input;
  assert.throws(() => store.save(task), /cleanup failed/);
  assert.equal(task.updated_at, asked);
  assert.equal(store.get(task.id, task.owner).pending_input?.id, "q");
  client.exec("DROP TRIGGER fail");

  // An event whose transaction can't start leaves later transactions working.
  vi.spyOn(client, "exec").mockImplementationOnce(() => {
    throw new Error("database is locked");
  });

  assert.throws(() => store.event(task, "task.started"), /locked/);
  store.transaction(() => store.event(task, "task.started"));
  assert.deepEqual(heard, ["agent.input_required", "task.started"]);
});

test("a failing listener neither undoes the commit nor stops other listeners", (t) => {
  const { store, task, heard } = transactionFixture(t);

  store.bus.prependListener("event", () => {
    throw new Error("listener failed");
  });

  store.transaction(() => {
    store.save(task);
    store.event(task, "task.started");
  });

  store.event(task, "task.completed");
  assert.deepEqual(heard, ["task.started", "task.completed"]);
  assert.equal(store.events(task.id, task.owner).length, 2);
});

test("a transaction announces one change per owner after it commits, and a rollback none", (t) => {
  const { store, task } = transactionFixture(t);
  const changes: (string | undefined)[] = [];
  store.bus.on("change", (owner?: string) => changes.push(owner));
  const before = store.revision("alice");
  const other = { ...task, id: "other", owner: "bob" };

  store.transaction(() => {
    store.save(task);
    store.event(task, "task.started");
    store.save(other);
    store.event(task, "task.queue_changed", { queue: [], paused: false });
    assert.deepEqual(changes, []);
  });

  assert.deepEqual(changes, ["alice", "bob"]);
  const committed = store.revision("alice");
  assert.notEqual(committed, before);

  assert.throws(() =>
    store.transaction(() => {
      store.save(task);
      throw new Error("write failed");
    }),
  );

  assert.deepEqual(changes, ["alice", "bob"]);
  assert.equal(store.revision("alice"), committed);

  // A later transaction still announces after the rollback.
  store.transaction(() => store.event(task, "task.completed"));
  assert.deepEqual(changes, ["alice", "bob", "alice"]);
});

test("writes outside a transaction, and deletions, change only their owner's revision", (t) => {
  const { store, task } = transactionFixture(t);
  const other = { ...task, id: "other", owner: "bob" };
  store.save(other);
  const alice = store.revision("alice");
  const bob = store.revision("bob");

  store.event(task, "task.started");
  assert.notEqual(store.revision("alice"), alice);
  assert.equal(store.revision("bob"), bob);

  store.delete(other.id, "bob");
  assert.notEqual(store.revision("bob"), bob);
});

test("a shared change reaches every owner, and another store's revisions differ", (t) => {
  const { store } = transactionFixture(t);
  const changes: (string | undefined)[] = [];
  store.bus.on("change", (owner?: string) => changes.push(owner));
  const alice = store.revision("alice");
  const bob = store.revision("bob");

  store.sharedChanged();
  assert.deepEqual(changes, [undefined]);
  assert.notEqual(store.revision("alice"), alice);
  assert.notEqual(store.revision("bob"), bob);

  // A restarted service starts counting again, under another boot id.
  const restarted = new Store(":memory:");
  t.onTestFinished(() => restarted.close());
  assert.notEqual(restarted.revision("bob"), bob);
});

test("stored tasks round-trip open provider state, and malformed ones fail with their id", (t) => {
  const { store, task } = transactionFixture(t);

  const withState = {
    ...task,
    provider_options: { claude: { approval_decider: "user" } },
    provider_state: { nested: [1, { kept: true }] },
  };

  store.save(withState);
  assert.deepEqual(store.get(task.id, task.owner), withState);

  const insert = store.database.client.prepare(
    "INSERT INTO tasks(id,owner,status,created_at,repository,body) VALUES(?,?,?,?,?,?)",
  );

  const row = encodeTask(task);
  const { title: _title, ...untitled } = JSON.parse(row.body);

  insert.run(
    "untitled",
    "alice",
    row.status,
    row.created_at,
    row.repository,
    JSON.stringify(untitled),
  );

  assert.throws(
    () => store.get("untitled", "alice"),
    /Stored task untitled is malformed: .*title/s,
  );

  // A list reports the bad record rather than hiding it.
  assert.throws(() => store.list("alice", {}), /Stored task untitled/);
});

test("stored events whose data isn't a JSON object fail with their id", (t) => {
  const { store, task } = transactionFixture(t);

  const { lastInsertRowid } = store.database.client
    .prepare("INSERT INTO events(task_id,type,timestamp,data) VALUES(?,?,?,?)")
    .run(task.id, "task.started", "now", "[1]");

  assert.throws(
    () => store.events(task.id, task.owner),
    new RegExp(`Stored event ${lastInsertRowid} is malformed`),
  );
});

test("execution storage counts committed UTF-8 JSON once and releases its counters after settlement", (t) => {
  const { store, task } = transactionFixture(t);
  const log = vi.spyOn(logging, "logEvent").mockImplementation(() => {});
  const before = store.event(task, "task.started").id;
  const other = { ...task, id: "unrelated" };
  store.save(other);
  const finish = store.beginEventStorage(task.id, 1);
  let serializations = 0;

  store.transaction(() => {
    store.eventOpaque(task, "fixture.activity", {
      response_ref: "fixture-response",
      raw_response: { fixture: true },
      content: {
        toJSON() {
          serializations++;

          return "é🧪";
        },
      },
    });

    store.eventOpaque(task, "agent.message", {
      role: "assistant",
      text: "日本語",
      raw_response: undefined,
    });

    store.event(other, "task.started");
  });

  expect(() =>
    store.transaction(() => {
      store.eventOpaque(task, "fixture.activity", {
        raw_response: { rolled_back: true },
      });

      throw new Error("rollback");
    }),
  ).toThrow("rollback");

  // Read the persisted strings independently of the production byte counter.
  const committed = store.database.client
    .prepare(
      "SELECT data, original_response FROM events WHERE task_id = ? AND id > ? ORDER BY id",
    )
    .all(task.id, before) as {
    data: string;
    original_response: string | null;
  }[];

  const bytes = committed.reduce(
    (total, row) =>
      total +
      new TextEncoder().encode(row.data + (row.original_response ?? "")).length,
    0,
  );

  finish("completed");
  expect(serializations).toBe(1);

  expect(log).toHaveBeenLastCalledWith("info", "task.event_storage", {
    task_id: task.id,
    turn: 1,
    status: "completed",
    event_count: 2,
    json_bytes: bytes,
    original_response_event_count: 1,
  });

  store.event(task, "task.completed");
  finish("completed");

  expect(
    log.mock.calls.filter(([, event]) => event === "task.event_storage"),
  ).toHaveLength(1);

  const next = store.beginEventStorage(task.id, 2);
  store.event(task, "task.started");
  next("interrupted");

  expect(log).toHaveBeenLastCalledWith("info", "task.event_storage", {
    task_id: task.id,
    turn: 2,
    status: "interrupted",
    event_count: 1,
    json_bytes: 2,
    original_response_event_count: 0,
  });
});

test("a failed storage summary cannot change settlement or leave its counters active", (t) => {
  const { store, task } = transactionFixture(t);

  const log = vi.spyOn(logging, "logEvent").mockImplementation(() => {
    throw new Error("diagnostics unavailable");
  });

  const finish = store.beginEventStorage(task.id, 1);
  store.event(task, "task.started");
  expect(() => finish("failed")).not.toThrow();
  log.mockReset();
  store.event(task, "task.completed");
  finish("failed");
  expect(log).not.toHaveBeenCalled();

  store.beginEventStorage(task.id, 2)("completed");

  expect(log).toHaveBeenCalledExactlyOnceWith("info", "task.event_storage", {
    task_id: task.id,
    turn: 2,
    status: "completed",
    event_count: 0,
    json_bytes: 0,
    original_response_event_count: 0,
  });
});

test("original responses resolve across pages by task-authorized lookup", async (t) => {
  const { claudeMessageNormalizer } =
    await import("../../../../../providers/claude/service/events/normalize.ts");

  const normalize = claudeMessageNormalizer(true);

  const { store, task } = deletionFixture();
  t.onTestFinished(() => store.close());
  let serializations = 0;

  const context = {
    emit: (type: string, data: Record<string, unknown>) =>
      store.eventOpaque(task, type, data),
    emitOpaque: (type: string, data: Record<string, unknown>) =>
      store.eventOpaque(task, type, data),
  } as unknown as import("../../providers/types.ts").RunContext;

  const delivery = (marker: string) => ({
    type: "assistant",
    uuid: "same-uuid",
    parent_tool_use_id: null,
    message: {
      id: "same-assistant-id",
      content: [
        { type: "text", text: "one" },
        { type: "text", text: "two" },
        {
          type: "tool_use",
          id: "read",
          name: "Read",
          input: { file_path: "a" },
        },
      ],
    },
    unique: marker,
    toJSON() {
      serializations++;
      const { toJSON: _, ...value } = this;

      return value;
    },
  });

  const first = delivery("first");

  normalize(
    context,
    first as unknown as import("@anthropic-ai/claude-agent-sdk").SDKMessage,
  );

  const siblings = store.events(task.id, task.owner).slice(-3);
  const responseRef = String(siblings[0]?.data.response_ref);
  assert.equal(serializations, 1);

  assert.ok(
    siblings.every(
      (event) =>
        event.data.response_ref === responseRef && !event.data.raw_response,
    ),
  );

  for (let i = 0; i < 1001; i++) store.event(task, "task.started", { turn: 1 });

  normalize(
    context,
    delivery(
      "second",
    ) as unknown as import("@anthropic-ai/claude-agent-sdk").SDKMessage,
  );

  assert.equal(serializations, 2);

  assert.ok(
    !store
      .recentEvents(task.id, task.owner)
      .some((event) => event.data.response_ref === responseRef),
  );

  assert.equal(
    (
      store.originalResponse(task.id, task.owner, responseRef) as {
        unique: string;
      }
    ).unique,
    "first",
  );

  assert.throws(
    () => store.originalResponse(task.id, "bob", responseRef),
    /Task not found/,
  );

  assert.equal(
    store.originalResponse("unrelated", task.owner, responseRef),
    undefined,
  );

  assert.equal(
    store.originalResponse(task.id, task.owner, "missing"),
    undefined,
  );

  const captures = store.database.client
    .prepare(
      "SELECT response_ref FROM events WHERE original_response IS NOT NULL",
    )
    .all();

  assert.equal(captures.length, 2);
  assert.notEqual(captures[0]?.response_ref, captures[1]?.response_ref);
});
