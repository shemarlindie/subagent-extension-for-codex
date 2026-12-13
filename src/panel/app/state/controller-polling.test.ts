import assert from "node:assert/strict";

import { expect, test, vi } from "vitest";

import { panelSettingsDefaults } from "../../../core/shared/settings/settings-schema.ts";
import {
  deferred,
  flush,
  setup,
  task,
  type FakeTransport,
} from "./controller-test-harness.ts";
import type { Task } from "./types.ts";

test.for(["boot:1", "boot:2"])(
  "startup reads the pane again only if previews reached a different revision (%s)",
  async (revision, t) => {
    vi.useFakeTimers();
    const { controller, transport } = setup();

    t.onTestFinished(() => {
      controller.dispose();
      vi.useRealTimers();
    });

    transport.handler = (name, args) =>
      name === "app_wait_for_updates" && !args.view ? { revision } : undefined;

    const starting = controller.start();

    controller.followPreviews({
      target: { conversation_id: "chat" },
      busy: false,
      receive: vi.fn(),
    });

    await starting;
    await vi.advanceTimersByTimeAsync(0);
    const views = transport.updateReads.filter((args) => args.view);
    assert.equal(views.length, revision === transport.revision ? 1 : 2);
  },
);

test.for(["loads", "fails"] as const)(
  "startup waits for a scope-triggered refresh that %s before following updates",
  async (outcome, t) => {
    const { controller, transport } = setup();
    transport.tasks = [task("a")];
    const context = deferred<unknown>();
    const details = deferred<unknown>();

    t.onTestFinished(() => {
      controller.dispose();
      context.resolve({ panel_scope: { conversation_id: null } });
      details.resolve({ events: [] });
    });

    transport.handler = (name) => {
      if (name === "get_panel_context") return context.promise;
      if (name === "view.activity") return details.promise;

      return undefined;
    };

    const starting = controller.start();
    await flush();

    transport.events.scope({
      panel_scope: { conversation_id: null },
      panel_selection: { task_id: "a", tab: "activity" },
    });

    context.resolve({ panel_scope: { conversation_id: null } });
    await flush();

    assert.equal(transport.polls.length, 0);

    if (outcome === "loads") {
      details.resolve({
        events: [{ id: 1, task_id: "a", type: "log", timestamp: "", data: {} }],
      });
    } else {
      details.reject(new Error("Activity unavailable"));
    }

    await starting;

    assert.equal(transport.polls.length, 1);

    if (outcome === "loads") {
      expect(transport.polls[0]).toMatchObject({
        after: "boot:1",
        view: { activity: { task_id: "a", after: 1 } },
      });
    } else {
      assert.match(controller.getSnapshot().error, /Activity unavailable/);
      assert.equal(controller.getSnapshot().connection, "Reconnecting…");
    }
  },
);

test("a startup view dropped for a scope change doesn't set the first wait's revision", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  const first = deferred<{ tasks: Task[] }>();
  let lists = 0;

  transport.handler = (name) => {
    if (name !== "app_list_tasks") return undefined;
    lists += 1;
    if (lists === 1) return first.promise;
    if (lists === 2) return Promise.reject(new Error("List unavailable"));

    return undefined;
  };

  const starting = controller.start();
  await flush();
  transport.events.scope({ panel_scope: { conversation_id: "chat-b" } });
  first.resolve({ tasks: [task("a")] });
  await starting;

  const [wait] = transport.polls;

  // Without a revision the service answers at once, so the new scope loads.
  assert.ok(wait);
  assert.equal(wait.after, undefined);
});

/** Holds the next long poll until the test supplies its revision and task. */
function holdPoll(transport: FakeTransport) {
  const poll = deferred<unknown>();

  transport.handler = (name, args) =>
    name === "app_wait_for_updates" && args.wait_ms ? poll.promise : undefined;

  return (revision: string, id: string) => {
    transport.handler = undefined;

    poll.resolve({
      revision,
      view: {
        built_at: Date.now(),
        json_bytes: 0,
        settings: panelSettingsDefaults,
        projects: transport.projects,
        list: { tasks: [task(id)] },
      },
    });
  };
}

test.for(["hidden", "submitting"] as const)(
  "the panel reads one fresh view on return after a poll finishes while %s",
  async (phase, t) => {
    vi.useFakeTimers();
    const { controller, transport, environment } = setup();

    t.onTestFinished(() => {
      controller.dispose();
      vi.useRealTimers();
    });

    const finish = holdPoll(transport);

    await controller.start();

    if (phase === "submitting") {
      // A failed submission leaves the poll's refresh pending until we return.
      controller.projects.add();

      await controller.submit(async () => {
        finish("boot:2", "old");
        await flush();
        environment.setHidden(true);

        throw new Error("Submission failed");
      });
    } else {
      // Stay on the list so the new session needs no task detail reads.
      controller.selection.showList();
      environment.setHidden(true);
      finish("boot:2", "old");
    }

    transport.calls.length = 0;
    await vi.advanceTimersByTimeAsync(30000);
    assert.equal(transport.updateReads.length, 0);
    assert.equal(controller.getSnapshot().tasks.length, 0);

    if (phase === "hidden") {
      transport.events.scope({ panel_scope: { conversation_id: "next" } });
      await flush();
      assert.equal(controller.getSnapshot().conversation, "next");
      assert.equal(transport.updateReads.length, 0);
    }

    transport.tasks = [task("new", "/repo/a", "next")];
    transport.revision = "boot:3";
    environment.setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(controller.getSnapshot().tasks[0]?.id, "new");
    assert.equal(transport.updateReads.length, 1);
    await vi.advanceTimersByTimeAsync(100);
    assert.equal(transport.polls.at(-1)?.after, transport.revision);
  },
);

for (const phase of ["connect", "read", "poll"] as const) {
  test(`host teardown during ${phase} stops further reads and refreshes`, async (t) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    t.onTestFinished(() => {
      vi.useRealTimers();
    });

    const { controller, transport } = setup();
    t.onTestFinished(() => controller.dispose());
    const gate = deferred<void>();
    if (phase === "connect") transport.connectGate = gate.promise;
    // The console's fallback refresh polls.
    if (phase === "poll") transport.streamUpdates();

    if (phase === "read") {
      transport.handler = (name) =>
        name === "app_list_tasks"
          ? gate.promise.then(() => ({ tasks: [] }))
          : undefined;
    }

    const starting = controller.start();
    await flush();

    if (phase === "poll") {
      await starting;

      transport.handler = (name) =>
        name === "app_list_tasks"
          ? gate.promise.then(() => ({ tasks: [] }))
          : undefined;

      vi.advanceTimersByTime(30000);
      await flush();
    }

    transport.events.teardown();
    const calls = transport.calls.length;
    gate.resolve();
    await starting;
    await flush();
    vi.advanceTimersByTime(30000);
    await flush();
    assert.equal(transport.calls.length, calls);
    assert.equal(transport.watches, phase === "poll" ? 1 : 0);
    assert.equal(transport.disposals, 1);
    await assert.rejects(controller.tool("app_list_tasks"), /closed/);
  });
}

test("a successful queued refresh clears the earlier read's failure", async (t) => {
  const { controller, transport } = setup();
  transport.tasks = [task("a")];
  const first = deferred<unknown>();

  t.onTestFinished(() => {
    controller.dispose();
    first.resolve({ tasks: [] });
  });

  transport.handler = (name) =>
    name === "app_list_tasks" ? first.promise : undefined;

  const starting = controller.start();
  await flush();
  await controller.refresh();
  transport.handler = undefined;
  first.reject(new Error("Temporary read failure"));
  await starting;

  assert.equal(controller.getSnapshot().connection, "Connected");
  assert.equal(controller.getSnapshot().error, "");

  assert.deepEqual(
    controller.getSnapshot().tasks.map((item) => item.id),
    ["a"],
  );
});

test("a successful refresh leaves action failures visible", async (t) => {
  const { controller, transport } = setup();
  const wait = deferred<unknown>();

  t.onTestFinished(() => {
    controller.dispose();
    wait.resolve({ tasks: [] });
  });

  await controller.start();

  transport.handler = (name) =>
    name === "app_list_tasks" ? wait.promise : undefined;

  const refreshing = controller.refresh();
  await flush();
  controller.reportActionFailure("Archive unavailable.");
  wait.resolve({ tasks: [task("a")] });
  await refreshing;

  expect(controller.getSnapshot().tasks.map((task) => task.id)).toEqual(["a"]);
  expect(controller.getSnapshot().actionFailure).toBe("Archive unavailable.");
});

test("the fallback refresh skips hidden panels and waits for a pending refresh", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const { controller, transport, environment } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.streamUpdates();
  await controller.start();
  environment.setHidden(true);

  const initial = transport.updateReads.length;
  vi.advanceTimersByTime(30000);
  await flush();
  assert.equal(transport.updateReads.length, initial);
  environment.setHidden(false);
  const gate = deferred<{ tasks: Task[] }>();

  transport.handler = (name) =>
    name === "app_list_tasks" ? gate.promise : undefined;

  vi.advanceTimersByTime(30000);
  await flush();
  const pending = transport.updateReads.length;
  assert.equal(pending, initial + 1);
  vi.advanceTimersByTime(60000);
  await flush();
  assert.equal(transport.updateReads.length, pending);
  gate.resolve({ tasks: [] });
  await flush();
  vi.advanceTimersByTime(30000);
  await flush();
  assert.equal(transport.updateReads.length, pending + 1);
});

test("the fallback refresh reports tool failures then retries successfully", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.streamUpdates();
  await controller.start();
  let fails = true;

  transport.handler = (name) =>
    name === "app_list_tasks" && fails
      ? Promise.reject(new Error("Host temporarily unavailable"))
      : undefined;

  vi.advanceTimersByTime(30000);
  await flush();
  assert.equal(controller.getSnapshot().connection, "Reconnecting…");
  assert.match(controller.getSnapshot().error, /temporarily unavailable/);
  fails = false;
  vi.advanceTimersByTime(30000);
  await flush();

  assert.equal(controller.getSnapshot().connection, "Connected");

  assert.equal(controller.getSnapshot().error, "");
});

test("embedded startup retries through its update wait when its first read fails", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  let fails = true;

  transport.handler = (name) =>
    name === "app_list_tasks" && fails
      ? Promise.reject(new Error("Host temporarily unavailable"))
      : undefined;

  await controller.start();
  assert.equal(controller.getSnapshot().connection, "Reconnecting…");
  assert.match(controller.getSnapshot().error, /temporarily unavailable/);
  assert.equal(transport.watches, 0);

  // The update wait's first try fails too.
  await flush();
  fails = false;

  const previousReads = transport.calls.filter(
    (call) => call.name === "app_list_tasks",
  ).length;

  // The update wait's first retry returns the view.
  vi.advanceTimersByTime(2000);
  await flush();

  assert.equal(
    transport.calls.filter((call) => call.name === "app_list_tasks").length,
    previousReads + 1,
  );

  assert.equal(controller.getSnapshot().connection, "Connected");

  assert.equal(controller.getSnapshot().error, "");
});

test("the panel retries missing scope when it reopens", async (t) => {
  vi.useFakeTimers();
  const { controller, transport, environment } = setup();

  t.onTestFinished(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  transport.initialConversation = () => Promise.resolve("chat");
  let attempts = 0;

  transport.handler = (name, args) => {
    if (name !== "get_panel_context") return undefined;
    attempts++;
    if (attempts <= 2) throw new Error("Context unavailable");

    return { panel_scope: { conversation_id: args.conversation_id } };
  };

  // Both startup and the first revision failed to resolve the chat.
  await controller.start();
  await flush();
  assert.equal(attempts, 2);
  environment.setHidden(true);
  // The minimum gap passes while hidden.
  await vi.advanceTimersByTimeAsync(100);
  assert.equal(attempts, 2);

  environment.setHidden(false);
  await flush();
  assert.equal(controller.getSnapshot().conversation, "chat");
  assert.equal(controller.getSnapshot().error, "");
});

test("the task list doesn't wait for workers, whose model discovery can take a while", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());

  transport.handler = (name) =>
    name === "list_workers" ? new Promise(() => {}) : undefined;

  await controller.start();
  assert.equal(controller.getSnapshot().taskListLoading, false);
  assert.equal(controller.getSnapshot().workersLoaded, false);
});

test("background refresh checks readiness without catalogs and reuses ready workers for five minutes", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());

  let ready = false;

  transport.handler = (name) =>
    name === "list_workers"
      ? [
          {
            provider: "claude",
            profiles: ["reviewer"],
            capabilities: {},
            readiness: ready
              ? { ready: true, details: {} }
              : { ready: false, message: "Claude Code not found", details: {} },
          },
        ]
      : undefined;

  const workerReads = () =>
    transport.calls.filter((call) => call.name === "list_workers").length;

  await controller.start();
  await controller.refresh();
  assert.equal(workerReads(), 2);

  assert.deepEqual(
    transport.calls.find((call) => call.name === "list_workers")?.args,
    { catalog: "omit" },
  );

  ready = true;
  await controller.refresh();
  await flush();
  assert.equal(controller.getSnapshot().workers[0]?.readiness?.ready, true);

  // Within five minutes, a ready list is reused.
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start + 4 * 60_000);
  await controller.refresh();
  assert.equal(workerReads(), 3);

  clock.mockReturnValue(start + 5 * 60_000 + 1000);
  ready = false;
  await controller.refresh();
  await flush();
  assert.equal(workerReads(), 4);
  assert.equal(controller.getSnapshot().workers[0]?.readiness?.ready, false);
});

test("a new revision refreshes a visible panel, and a hidden one once it is shown", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const { controller, transport, environment } = setup();
  t.onTestFinished(() => controller.dispose());
  await controller.start();

  const reads = () =>
    transport.calls.filter((call) => call.name === "app_list_tasks").length;

  const initial = reads();
  transport.events.revision("boot:1");
  vi.advanceTimersByTime(100);
  await flush();
  assert.equal(reads(), initial + 1);

  environment.setHidden(true);
  transport.events.revision("boot:2");
  vi.advanceTimersByTime(100);
  await flush();
  assert.equal(reads(), initial + 1);
  environment.setHidden(false);
  await flush();
  assert.equal(reads(), initial + 2);
});

test("each completed refresh restarts the fallback wait", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.streamUpdates();
  await controller.start();

  const reads = () =>
    transport.calls.filter((call) => call.name === "app_list_tasks").length;

  const initial = reads();
  vi.advanceTimersByTime(20000);
  await controller.refresh();
  vi.advanceTimersByTime(20000);
  await flush();
  assert.equal(reads(), initial + 1);
  vi.advanceTimersByTime(10000);
  await flush();
  assert.equal(reads(), initial + 2);
});

test("a refresh leaves the connection status the transport reports", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  await controller.start();
  assert.equal(controller.getSnapshot().connection, "Connected");

  transport.events.status("Connected");
  await controller.refresh();
  assert.equal(controller.getSnapshot().connection, "Connected");

  transport.handler = (name) =>
    name === "app_list_tasks"
      ? Promise.reject(new Error("Host temporarily unavailable"))
      : undefined;

  await assert.rejects(controller.refresh(), /temporarily unavailable/);
  assert.equal(controller.getSnapshot().connection, "Connected");
});

test("a held wait's view older than the one applied is ignored", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("current")];
  transport.revision = "boot:5";
  const finish = holdPoll(transport);

  await controller.start();

  // Built before the read the panel already applied.
  finish("boot:4", "older");
  await flush();

  assert.deepEqual(
    controller.getSnapshot().tasks.map((item) => item.id),
    ["current"],
  );
});

test("a pending project read is shared, dropped once the global workers change, and kept until replaced", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());

  let ready = false;
  const projectRead = deferred<unknown>();

  transport.handler = (name, args) => {
    if (name !== "list_workers") return undefined;
    if (args.repository && !ready) return projectRead.promise;

    return [
      {
        provider: "claude",
        profiles: [],
        capabilities: {},
        readiness: ready
          ? { ready: true, details: {} }
          : { ready: false, message: "Claude Code not found", details: {} },
      },
    ];
  };

  const projectReads = () =>
    transport.calls.filter(
      (call) => call.name === "list_workers" && call.args.repository,
    ).length;

  await controller.start();
  void controller.projectWorkerReads.load("/repo");
  void controller.projectWorkerReads.load("/repo");
  assert.equal(projectReads(), 1);

  // Claude becoming ready drops the pending read, which arrives stale.
  ready = true;
  await controller.refresh();
  projectRead.resolve([]);
  await flush();
  assert.deepEqual(controller.getSnapshot().projectWorkers, {});

  void controller.projectWorkerReads.load("/repo");
  await flush();
  assert.equal(projectReads(), 2);

  const shownReady = () =>
    controller.getSnapshot().projectWorkers["/repo"]?.[0]?.readiness?.ready;

  assert.equal(shownReady(), true);

  // Forms keep the folder's workers until the reread a change calls for lands.
  transport.projects = [{ repository: "/repo", kind: "repository" }];
  await controller.refresh();
  await flush();
  assert.equal(controller.getSnapshot().projects.length, 1);
  assert.equal(shownReady(), true);
});

test("a project's workers are read each time a form asks, and a failed read keeps what it showed", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());

  const worker = (ready: boolean) => ({
    provider: "claude",
    profiles: [],
    capabilities: {},
    readiness: ready
      ? { ready: true, details: {} }
      : { ready: false, message: "Claude Code not found", details: {} },
  });

  const answers: (() => unknown)[] = [
    () => [worker(false)],
    () => Promise.reject(new Error("Service restarting")),
  ];

  transport.handler = (name, args) => {
    if (name !== "list_workers") return undefined;

    return args.repository ? answers.shift()?.() : [worker(true)];
  };

  const projectReads = () =>
    transport.calls.filter(
      (call) => call.name === "list_workers" && call.args.repository,
    ).length;

  const shownReady = () =>
    controller.getSnapshot().projectWorkers["/repo"]?.[0]?.readiness?.ready;

  await controller.start();
  await controller.projectWorkerReads.load("/repo");
  assert.equal(shownReady(), false);

  await controller.projectWorkerReads.load("/repo");
  assert.equal(projectReads(), 2);
  assert.equal(shownReady(), false);

  // Refreshes leave project reads to the forms.
  await controller.refresh();
  await flush();
  assert.equal(projectReads(), 2);

  // A failed first read has no scoped choices to keep, so the form offers retry.
  answers.push(
    () => Promise.reject(new Error("Disconnected")),
    () => [worker(true)],
  );

  await controller.projectWorkerReads.load("/fresh");

  assert.ok(
    controller.getSnapshot().projectWorkers["/fresh"]?.[0]
      ?.model_discovery_error,
  );

  await controller.projectWorkerReads.load("/fresh", true);

  assert.equal(
    controller.getSnapshot().projectWorkers["/fresh"]?.[0]
      ?.model_discovery_error,
    undefined,
  );

  assert.deepEqual(transport.calls.at(-1)?.args, {
    repository: "/fresh",
    catalog: "refresh",
  });
});
