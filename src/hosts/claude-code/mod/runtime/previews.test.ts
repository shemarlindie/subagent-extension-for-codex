import { expect, test, vi } from "vitest";

import {
  deferred,
  flush,
  setup,
  task,
} from "../../../../panel/app/state/controller-test-harness.ts";
import { Previews } from "./previews.ts";

test("compact views share one revision wait and a completed pin needs no more waits", async (t) => {
  vi.useFakeTimers();
  const { controller, transport, environment } = setup();

  t.onTestFinished(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  environment.setHidden(true);

  const previews = new Previews("chat", controller, {
    redraw: vi.fn(),
    log: vi.fn(),
  });

  let wait = deferred<{ revision: string }>();

  transport.handler = (name) =>
    name === "app_wait_for_updates" ? wait.promise : undefined;

  function release(revision: string) {
    wait.resolve({ revision });
    wait = deferred<{ revision: string }>();
  }

  const lists = () =>
    transport.calls.filter((call) => call.name === "app_list_tasks");

  previews.refresh();
  await flush();
  expect(transport.polls).toHaveLength(0);

  const row = task("work", "/repo", "chat");
  transport.tasks = [row];
  previews.refresh();
  await flush();
  previews.pin(row.id);
  release("boot:1");
  await vi.advanceTimersByTimeAsync(100);
  expect(transport.polls[1]).toMatchObject({ after: "boot:1" });
  expect(transport.polls[1]).not.toHaveProperty("view");
  expect(transport.polls[1]).not.toHaveProperty("draft");
  const count = lists().length;
  release("boot:1");
  await vi.advanceTimersByTimeAsync(1000);
  expect(lists()).toHaveLength(count);

  transport.tasks = [{ ...row, status: "completed" }];
  release("boot:2");
  await vi.advanceTimersByTimeAsync(20000);
  expect(lists()).toHaveLength(count + 1);
  expect(transport.polls).toHaveLength(3);
  expect(previews.summary?.status).toBe("completed");
  previews.pin(row.id);
  expect(previews.summary).toBeUndefined();
});

test("a session switch loads immediately and ignores the old conversation's late replies", async (t) => {
  const { controller, transport, environment } = setup();
  t.onTestFinished(() => controller.dispose());
  environment.setHidden(true);
  const host = { redraw: vi.fn(), log: vi.fn() };
  const before = new Previews("before", controller, host);
  const next = new Previews("next", controller, host);
  const first = deferred<unknown>();
  const wait = deferred<unknown>();
  const row = task("one", "/repo", "before");
  const other = task("two", "/repo", "next");

  transport.handler = (name, args) => {
    if (name === "app_wait_for_updates") return wait.promise;

    if (name === "app_list_tasks" && args.conversation_id === "before") {
      return first.promise;
    }

    return undefined;
  };

  before.refresh();
  before.detach();
  transport.tasks = [other];
  next.refresh();
  await flush();
  expect(next.summary?.id).toBe(other.id);
  next.pin(other.id);
  first.resolve({ tasks: [row] });
  await flush();
  expect(before.task(row.id)).toBeUndefined();
  expect(next.pinned).toBe(other.id);
  next.detach();
  const count = transport.calls.length;
  wait.resolve({ revision: "boot:2" });
  await flush();
  expect(transport.calls).toHaveLength(count);
});

test("a completed pin survives paging but clears when the task leaves the conversation", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());

  const previews = new Previews("chat", controller, {
    redraw: vi.fn(),
    log: vi.fn(),
  });

  const row = task("done", "/repo", "chat");
  row.status = "completed";
  transport.tasks = [row];
  previews.refresh();
  await flush();
  previews.pin(row.id);

  const empty = {
    ...controller.getSnapshot(),
    scopeKnown: true,
    taskListLoading: false,
  };

  const paged = { ...empty, readCompleted: { "/repo": 1 } };

  previews.fromPane(paged, { ...empty, tasks: [row] });
  await flush();
  expect(previews.pinned).toBe(row.id);

  transport.tasks = [];
  previews.fromPane(empty, paged);
  await flush();
  expect(previews.pinned).toBeUndefined();
  expect(previews.task(row.id)).toBeUndefined();
});
