import assert from "node:assert/strict";

import { expect, test, vi } from "vitest";

import { decodedEvent } from "../../../core/shared/events/decode.ts";
import { panelSettingsDefaults } from "../../../core/shared/settings/settings-schema.ts";
import { windowActivity } from "../../../core/shared/tasks/activity/activity-tail.ts";
import {
  deferred,
  flush,
  setup,
  task,
  type FakeTransport,
} from "./controller-test-harness.ts";
import type { PanelView, UpdateRead } from "./panel-view.ts";
import { taskListArgs } from "./task-list-read.ts";

test("a default selection shows history loading until its details arrive", async (t) => {
  const { controller, transport } = setup(true);
  t.onTestFinished(() => controller.dispose());

  const selected = task("task-1", "/repo/a", "thread-one");

  transport.context = {
    panel_scope: { conversation_id: "thread-one" },
  };

  transport.tasks = [selected];
  const details = deferred<void>();

  const answers: Record<string, unknown> = {
    "view.activity": { events: [] },
    "view.chat": { items: [], next_cursor: 0 },
  };

  transport.handler = (name) =>
    name in answers ? details.promise.then(() => answers[name]) : undefined;

  assert.equal(controller.getSnapshot().taskListLoading, true);
  const starting = controller.start();
  await flush();

  // The first view had no selection, so the list chose one to read.
  assert.equal(controller.getSnapshot().taskListLoading, false);
  assert.equal(controller.getSnapshot().selected, selected.id);
  assert.equal(controller.getSnapshot().loadingTaskHistory, selected.id);

  details.resolve();
  await starting;
  assert.equal(controller.getSnapshot().loadingTaskHistory, undefined);
});

test("returning to a task rejects chat and activity from its previous selection", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a"), task("b")];
  await controller.start();
  const activityRead = deferred<unknown>();
  const chatRead = deferred<unknown>();
  let firstSelection = true;

  transport.handler = (name, args) => {
    if (firstSelection && args.task_id === "a") {
      if (name === "view.activity") return activityRead.promise;
      if (name === "view.chat") return chatRead.promise;
    }

    // Each read returns what follows its cursor, as the service does.
    if (name === "view.activity") {
      return {
        events:
          Number(args.after) < 2
            ? [
                {
                  id: 2,
                  task_id: args.task_id,
                  type: "log",
                  timestamp: "",
                  data: {},
                },
              ]
            : [],
      };
    }

    if (name === "view.chat") return { items: [], next_cursor: 2 };

    return undefined;
  };

  const timing = vi.spyOn(controller.timing, "observe");
  const first = controller.selection.select("a");
  firstSelection = false;
  await controller.selection.select("b");
  await controller.selection.select("a");

  activityRead.resolve({
    events: [{ id: 1, task_id: "a", type: "log", timestamp: "", data: {} }],
  });

  chatRead.resolve({ items: [], next_cursor: 1 });

  await first;
  await flush();
  assert.equal(controller.getSnapshot().selected, "a");
  assert.equal(controller.getSnapshot().chat?.cursor, 2);

  assert.deepEqual(
    controller.getSnapshot().events.map((item) => item.id),
    [2],
  );

  expect(timing).toHaveBeenCalledWith("view", "merge", 0, {
    stale_count: 1,
  });
});

for (const transition of [
  "a newer turn",
  "reselecting the same task",
  "returning from latest activity",
] as const) {
  test(`late turn activity cannot replace ${transition}`, async (t) => {
    const { controller, transport } = setup();
    t.onTestFinished(() => controller.dispose());
    transport.tasks = [task("a"), task("b")];
    await controller.start();
    await controller.selection.select("a");

    const oldRead = deferred<unknown>();
    const newRead = deferred<unknown>();
    let reads = 0;

    transport.handler = (name) => {
      if (name === "app_get_turn_activity") {
        return reads++ === 0 ? oldRead.promise : newRead.promise;
      }

      return undefined;
    };

    const oldTurn = controller.taskDetails.viewTurn(1);

    if (transition === "reselecting the same task") {
      await controller.selection.select("b");
      await controller.selection.select("a");
    } else if (transition === "returning from latest activity") {
      controller.taskDetails.showLatest();
    }

    const newTurn = controller.taskDetails.viewTurn(2);

    const events = [
      { id: 2, task_id: "a", type: "log", timestamp: "", data: {} },
    ];

    newRead.resolve({ turn: 2, events });
    await newTurn;

    oldRead.resolve({ turn: 1, events: [] });
    await oldTurn;

    const focus = controller.getSnapshot().activityFocus;
    assert.equal(focus?.turn, 2);
    assert.ok(focus?.range && focus.range !== "loading");

    assert.deepEqual(
      focus.range.events.map((event) => event.id),
      [2],
    );
  });
}

test("the activity view shows the service's window and its tally, and polls for new events", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a")];
  await controller.start();

  const events = Array.from({ length: 1005 }, (_, i) =>
    decodedEvent({
      id: i + 1,
      task_id: "a",
      type: "log",
      timestamp: "",
      data: {},
    }),
  );

  transport.handler = (name, args) =>
    name === "view.activity"
      ? windowActivity(events, Number(args.after))
      : undefined;

  await controller.selection.select("a");

  assert.deepEqual(
    controller.getSnapshot().events.map((item) => item.id),
    events.slice(-200).map((item) => item.id),
  );

  assert.equal(controller.getSnapshot().droppedEvents?.count, 805);

  assert.deepEqual(
    transport.calls
      .filter((call) => call.name === "view.activity")
      .map((call) => call.args.after),
    [0],
  );

  await controller.refresh();

  assert.equal(
    transport.calls.filter((call) => call.name === "view.activity").at(-1)?.args
      .after,
    1005,
  );

  assert.equal(controller.getSnapshot().events.length, 200);
});

test("a poll overlapping a refresh keeps each activity event once and appends new events", async (t) => {
  const { controller, transport } = setup(true);
  transport.tasks = [task("a")];
  controller.applyScope({ panel_scope: { conversation_id: null } }, false);
  const held = deferred<UpdateRead>();

  t.onTestFinished(() => {
    controller.dispose();
    held.resolve({ revision: "boot:3" });
  });

  const events = [1, 2, 3].map((id) =>
    decodedEvent({ id, task_id: "a", type: "log", timestamp: "", data: {} }),
  );

  let stored = 1;

  transport.handler = (name, args) => {
    if (name === "view.activity") {
      return windowActivity(events.slice(0, stored), Number(args.after));
    }

    if (name === "app_wait_for_updates" && args.wait_ms) {
      return held.promise;
    }

    return undefined;
  };

  await controller.start();
  stored = 2;
  transport.revision = "boot:2";
  await controller.refresh();

  held.resolve({
    revision: "boot:3",
    view: {
      built_at: Date.now(),
      json_bytes: 0,
      settings: panelSettingsDefaults,
      projects: transport.projects,
      list: { tasks: transport.tasks },
      chat: { items: [], next_cursor: 0 },
      activity: { events: events.slice(1) },
    },
  });

  await flush();

  assert.deepEqual(
    controller.getSnapshot().events.map((event) => event.id),
    [1, 2, 3],
  );
});

/** Chat as the service returns it once the worker's reply `id` is stored. */
const storedReply = (id: string, text: string) => ({
  items: [
    {
      kind: "message",
      id,
      event_id: 3,
      message: {
        id,
        event_id: 3,
        timestamp: "",
        turn: 1,
        from: "worker",
        kind: "reply",
        text,
      },
    },
  ],
  next_cursor: 3,
});

type HeldWait = {
  draft?: { task_id: string };
  wait_id?: string;
  replaces?: string;
};

/** Answers draft reads, and lists the update waits the panel held. */
function followDrafts(transport: FakeTransport) {
  transport.handler = (name, args) =>
    name === "app_wait_for_updates" && !args.wait_ms && args.draft
      ? { revision: transport.revision, draft: null, running: true }
      : undefined;

  const held = () =>
    transport.calls
      .filter(
        ({ name, args }) => name === "app_wait_for_updates" && args.wait_ms,
      )
      .map(({ args }) => args as HeldWait);

  return { held };
}

test("selecting another running task or opening its Chat moves the held update wait to its draft at once", async (t) => {
  const { controller, transport } = setup(true);
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a"), task("b")];
  const { held } = followDrafts(transport);
  // The panel opens on Activity, so its first wait follows no draft.
  controller.selection.setTab("activity");
  await controller.start();
  await flush();
  const activity = held().at(-1);
  assert.equal(controller.getSnapshot().selected, "a");
  assert.equal(activity?.draft, undefined);

  controller.selection.setTab("chat");
  await flush();
  const chat = held().at(-1);
  assert.equal(chat?.draft?.task_id, "a");
  assert.equal(chat.replaces, activity?.wait_id);

  await controller.selection.select("b");
  await flush();
  const other = held().at(-1);
  assert.equal(other?.draft?.task_id, "b");
  assert.equal(other.replaces, chat.wait_id);
});

test("reopening a running task's Chat moves a held update wait that follows no draft to its draft", async (t) => {
  const { controller, transport } = setup(true);
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a")];
  const { held } = followDrafts(transport);
  const draftRead = transport.handler;
  const answered = deferred<unknown>();

  transport.handler = (name, args) =>
    name === "app_wait_for_updates" && args.wait_ms && args.draft
      ? answered.promise
      : draftRead?.(name, args);

  await controller.start();
  await controller.selection.select("a");
  controller.selection.setTab("chat");
  await flush();
  const chat = held().length;
  assert.equal(held().at(-1)?.draft?.task_id, "a");

  // The wait that follows the draft returns while the list shows.
  controller.selection.back();
  transport.revision = "boot:2";
  answered.resolve({ revision: "boot:2", draft: null, running: true });
  await vi.waitFor(() => assert.ok(held().length > chat));
  const list = held().at(-1);
  assert.equal(list?.draft, undefined);

  await controller.selection.select("a");
  await flush();
  const reopened = held().at(-1);
  assert.equal(reopened?.draft?.task_id, "a");
  assert.equal(reopened.replaces, list?.wait_id);
});

test("showing a hidden panel on a running task's Chat moves the held update wait to its draft", async (t) => {
  const { controller, transport, environment } = setup(true);
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a")];
  const { held } = followDrafts(transport);
  environment.setHidden(true);
  await controller.start();
  await controller.selection.select("a");
  controller.selection.setTab("chat");
  await flush();
  const hidden = held().at(-1);
  assert.equal(hidden?.draft, undefined);

  environment.setHidden(false);
  await flush();
  const shown = held().at(-1);
  assert.equal(shown?.draft?.task_id, "a");
  assert.equal(shown.replaces, hidden?.wait_id);
});

test("a draft cleared while a view is in flight stays until a later view's Chat holds its message", async (t) => {
  const { controller, transport } = setup(true);
  t.onTestFinished(() => controller.dispose());
  transport.streamUpdates();
  transport.tasks = [task("a")];
  await controller.start();

  transport.events.draft({
    task_id: "a",
    message_id: "m",
    offset: 0,
    text: "Hello\n\n",
  });

  const older = deferred<unknown>();
  const later = deferred<unknown>();
  const chats = [older.promise, later.promise];

  transport.handler = (name) =>
    name === "view.chat" ? chats.shift() : undefined;

  const refreshing = controller.refresh();
  await flush();
  transport.events.draft({ task_id: "a", message_id: "m", cleared: true });

  // Read before the message was stored, so it can't settle the clear.
  older.resolve({ items: [], next_cursor: 0 });
  await flush();
  assert.equal(controller.getSnapshot().draft?.text, "Hello");

  later.resolve(storedReply("m", "Hello"));
  await refreshing;
  await flush();
  assert.equal(controller.getSnapshot().draft, undefined);

  assert.deepEqual(
    controller.getSnapshot().chat?.items.map((item) => item.id),
    ["m"],
  );
});

test.for(["stored", "never stored"] as const)(
  "a listed draft whose turn ends is settled by its own view's Chat when the message is %s",
  async (outcome, t) => {
    const { controller, transport } = setup(true);
    t.onTestFinished(() => controller.dispose());
    transport.streamUpdates();

    transport.tasks = [
      { ...task("a"), draft: { message_id: "listed", text: "Complete reply" } },
    ];

    await controller.start();
    transport.tasks = [{ ...task("a"), status: "completed" }];

    transport.handler = (name) =>
      name === "view.chat" && outcome === "stored"
        ? storedReply("listed", "Complete reply")
        : undefined;

    await controller.refresh();
    assert.equal(controller.getSnapshot().draft, undefined);

    assert.deepEqual(
      controller.getSnapshot().chat?.items.map((item) => item.id),
      outcome === "stored" ? ["listed"] : [],
    );
  },
);

test("earlier Chat loads with the next view, and a view asked for before it loaded is read again", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a")];
  await controller.start();

  const note = (id: string, event_id: number) => ({
    kind: "note",
    id,
    event_id,
    timestamp: "",
    note: "compaction",
    text: id,
  });

  const held = deferred<unknown>();
  let hold = false;

  transport.handler = (name, args) => {
    if (name !== "view.chat") return undefined;

    if (hold) {
      hold = false;

      return held.promise;
    }

    return args.older
      ? { items: [], earlier: [note("a", 1)], next_cursor: 2 }
      : { items: [note("b", 2)], next_cursor: 2, older: true };
  };

  await controller.selection.select("a");

  // A view already reading when the page is asked for doesn't answer it, so
  // the next view asks again.
  hold = true;
  const reading = controller.refresh();
  await flush();
  const loading = controller.taskDetails.loadOlderChat();
  held.resolve({ items: [], next_cursor: 2, older: true });
  await Promise.all([reading, loading]);
  await flush();

  assert.deepEqual(
    transport.calls.filter((call) => call.name === "view.chat").at(-1)?.args,
    { task_id: "a", after: 2, from: "b", older: true },
  );

  const chat = controller.getSnapshot().chat;

  assert.deepEqual(
    chat?.items.map((item) => item.id),
    ["a", "b"],
  );

  assert.equal(chat?.loadingOlder, undefined);

  // A view that read from the old first item would skip updates to the page.
  const stale = {
    args: {
      list: taskListArgs(controller.getSnapshot()),
      chat: { task_id: "a", after: 2, from: "b" },
    },
    selection: controller.selection.generation,
    draftRead: 0,
    scope: 0,
    projects: 0,
    tab: 0,
  };

  const view = {
    chat: { items: [], next_cursor: 2, older: true },
    activity: { events: [] },
  } as unknown as PanelView;

  assert.equal(controller.taskDetails.merge(stale, view), false);
  assert.equal(controller.getSnapshot().chat, chat);
});

test("later Chat loads below the window, and returning to the latest replaces it", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("a")];
  await controller.start();

  const note = (id: string, event_id: number) => ({
    kind: "note",
    id,
    event_id,
    timestamp: "",
    note: "compaction",
    text: id,
  });

  transport.handler = (name, args) => {
    if (name !== "view.chat") return undefined;
    if (args.latest) return { items: [note("z", 9)], next_cursor: 9 };

    return args.newer
      ? { items: [], later: [note("b", 2)], next_cursor: 9, newer: true }
      : { items: [note("a", 1)], next_cursor: 9, newer: true };
  };

  await controller.selection.select("a");
  await controller.taskDetails.loadNewerChat();
  await flush();

  const chatCalls = () =>
    transport.calls.filter((call) => call.name === "view.chat");

  assert.deepEqual(chatCalls().at(-1)?.args, {
    task_id: "a",
    after: 9,
    to: "a",
    newer: true,
  });

  assert.deepEqual(
    controller.getSnapshot().chat?.items.map((item) => item.id),
    ["a", "b"],
  );

  // Later views read through the window's last item.
  await controller.refresh();
  assert.equal(chatCalls().at(-1)?.args.to, "b");

  await controller.taskDetails.loadLatestChat();
  await flush();

  assert.deepEqual(chatCalls().at(-1)?.args, {
    task_id: "a",
    after: 0,
    latest: true,
  });

  const chat = controller.getSnapshot().chat;

  assert.deepEqual(
    chat?.items.map((item) => item.id),
    ["z"],
  );

  assert.equal(chat?.newer, undefined);
});
