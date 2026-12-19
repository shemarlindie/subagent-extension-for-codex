import { expect, onTestFinished, test, vi } from "vitest";

import {
  flush,
  setup,
} from "../../../../panel/app/state/controller-test-harness.ts";
import { Previews } from "./previews.ts";

function hiddenPanel() {
  vi.useFakeTimers();
  const { controller, environment, transport } = setup();
  environment.setHidden(true);
  const call = vi.fn<NonNullable<typeof transport.handler>>();
  transport.handler = call;

  onTestFinished(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  return {
    call,
    previews: new Previews("chat", vi.fn()),
    follow: controller.followPreviews,
  };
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

test("a hidden preview follows work, keeps the finished composer pin and stops polling", async () => {
  const { call, previews, follow } = hiddenPanel();

  call
    .mockResolvedValueOnce({
      revision: "boot:0",
      previews: {
        hash: "working",
        tasks: [{ ...done, kind: "running", label: "Working", busy: true }],
      },
    })
    .mockResolvedValueOnce(initial);

  follow(previews);
  await flush();
  previews.toggleComposerPin(done.id);

  await vi.advanceTimersByTimeAsync(100);

  expect(call).toHaveBeenLastCalledWith("app_wait_for_updates", {
    after: "boot:0",
    previews: { conversation_id: "chat", hash: "working" },
    wait_ms: expect.any(Number),
    wait_id: expect.any(String),
  });

  await vi.advanceTimersByTimeAsync(20000);
  expect(call).toHaveBeenCalledTimes(2);
  expect(previews.summary?.kind).toBe("completed");
  previews.toggleComposerPin(done.id);
  expect(previews.summary).toBeUndefined();

  previews.toggleComposerPin(done.id);
  previews.receive({ hash: "empty", tasks: [] });
  expect(previews.composerPin).toBeUndefined();
});

test("an unread result stays above working tasks until marked read", () => {
  const previews = new Previews("chat", vi.fn());

  const working = {
    ...done,
    id: "work",
    kind: "running" as const,
    busy: true,
    unread: true,
  };

  const unread = { ...done, unread: true };
  const input = { ...done, id: "ask", kind: "input" as const };

  previews.receive({ hash: "attention", tasks: [working, unread, input] });
  expect(previews.summary).toBe(input);
  previews.toggleComposerPin(working.id);
  expect(previews.summary).toBe(working);
  previews.toggleComposerPin(working.id);

  previews.receive({ hash: "unread", tasks: [working, unread] });
  expect(previews.summary).toBe(unread);
  previews.receive({ hash: "read", tasks: [working, done] });
  expect(previews.summary).toBe(working);
});

test("a replaced first read cannot restore a task after a restart", async () => {
  const { call, previews, follow } = hiddenPanel();
  const receive = vi.spyOn(previews, "receive");

  call.mockResolvedValueOnce(initial).mockResolvedValueOnce({
    revision: "restart:0",
    previews: { hash: "empty", tasks: [] },
  });

  follow(previews);
  follow(previews);
  await flush();

  expect(call.mock.calls[1]?.[1].replaces).toBe(
    call.mock.calls[0]?.[1].wait_id,
  );

  expect(receive).toHaveBeenCalledTimes(1);
  expect(previews.target.hash).toBe("empty");
  expect(previews.task(done.id)).toBeUndefined();
});

test("switching sessions interrupts a reconnect delay", async () => {
  const { call, previews, follow } = hiddenPanel();

  call
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(initial);

  follow(previews);
  await flush();
  const current = new Previews("next", vi.fn());
  follow(current);
  await flush();
  expect(current.task(done.id)).toEqual(done);
  expect(previews.task(done.id)).toBeUndefined();
});
