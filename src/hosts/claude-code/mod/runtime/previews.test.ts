import { expect, onTestFinished, test, vi } from "vitest";

import {
  deferred,
  flush,
} from "../../../../panel/app/state/controller-test-harness.ts";
import { Controller } from "../../../../panel/app/state/controller.ts";
import type { Host } from "./host.ts";
import { Previews } from "./previews.ts";
import { ModTransport } from "./transport.ts";

function setup() {
  const call = vi.fn<Host["callPanelTool"]>();

  const transport = new ModTransport({
    callPanelTool: call,
    sessionId: vi.fn(),
    submit: vi.fn(),
  });

  const controller = new Controller(transport, {
    hidden: () => true,
    wide: () => false,
  });

  onTestFinished(() => controller.dispose());

  const attach = (session: string) => {
    transport.previews?.detach();

    const previews = new Previews(session, controller, {
      redraw: vi.fn(),
      log: vi.fn(),
    });

    transport.previews = previews;
    previews.refresh();

    return previews;
  };

  return { call, attach, controller };
}

const done = {
  id: "one",
  title: "Review",
  kind: "completed" as const,
  label: "Completed",
};

const initial = {
  revision: "boot:1",
  previews: { hash: "done", tasks: [done] },
};

test("a hidden preview shares the update wait and stops polling when a pin finishes", async () => {
  vi.useFakeTimers();

  onTestFinished(() => {
    vi.useRealTimers();
  });

  const { call, attach } = setup();
  const wait = deferred<unknown>();

  call
    .mockResolvedValueOnce({
      revision: "boot:0",
      previews: {
        hash: "working",
        tasks: [{ ...done, kind: "running", label: "Working", busy: true }],
      },
    })
    .mockReturnValueOnce(wait.promise);

  const previews = attach("chat");
  await flush();
  previews.pin(done.id);

  expect(call).toHaveBeenLastCalledWith("app_wait_for_updates", {
    after: "boot:0",
    previews: {
      conversation_id: "chat",
      known: { revision: "boot:0", hash: "working" },
    },
    wait_ms: expect.any(Number),
    wait_id: expect.any(String),
  });

  wait.resolve(initial);
  await vi.advanceTimersByTimeAsync(20000);
  expect(call).toHaveBeenCalledTimes(2);
  expect(previews.summary?.kind).toBe("completed");
  previews.pin(done.id);
  expect(previews.summary).toBeUndefined();
});

test("a session switch loads immediately and ignores the old conversation's late replies", async () => {
  const { call, attach } = setup();
  const late = deferred<unknown>();
  call.mockReturnValueOnce(late.promise).mockResolvedValueOnce(initial);
  const before = attach("before");
  const current = attach("current");
  await flush();
  current.pin(done.id);

  late.resolve({
    revision: "boot:2",
    previews: { hash: "old", tasks: [{ ...done, id: "old" }] },
  });

  await flush();
  expect(before.task("old")).toBeUndefined();
  expect(current.pinned).toBe(done.id);
});

test.each(["boot:3", "restart:0"])(
  "a preview removal at %s clears a filtered pin despite a late view",
  async (revision) => {
    const { call, attach, controller } = setup();
    const late = deferred<unknown>();

    call
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({
        revision,
        previews: { hash: "empty", tasks: [] },
      });

    const previews = attach("chat");
    await flush();
    previews.pin(done.id);
    const view = { list: { project: "/elsewhere" } };
    const first = controller.tool("app_wait_for_updates", { view });
    await controller.tool("app_wait_for_updates", { view });
    expect(previews.pinned).toBeUndefined();
    late.resolve({ revision: "boot:2" });
    await first;
    expect(previews.task(done.id)).toBeUndefined();
  },
);

test("an unchanged response uses its own baseline when a concurrent rename is undone", async () => {
  const { call, attach } = setup();
  call.mockResolvedValueOnce(initial);
  const previews = attach("chat");
  await flush();
  const held = previews.request();

  previews.request().receive({
    revision: "boot:2",
    previews: { hash: "changed", tasks: [{ ...done, title: "Renamed" }] },
  });

  expect(previews.task(done.id)?.title).toBe("Renamed");
  held.receive({ revision: "boot:3" });
  expect(previews.task(done.id)?.title).toBe(done.title);
});
