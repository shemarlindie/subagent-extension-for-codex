import { expect, test, vi } from "vitest";

import {
  setup,
  task,
} from "../../../../panel/app/state/controller-test-harness.ts";
import { ChatReader, READING_POSITION } from "./chat-reader.ts";

test("returning to Chat keeps new replies unread at the covered row until the reader catches up", async (t) => {
  const { controller, transport } = setup();
  t.onTestFinished(() => controller.dispose());
  transport.tasks = [task("one")];
  await controller.start();
  await controller.selection.select("one");
  vi.useFakeTimers();

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const host = { scrollTo: vi.fn(async () => {}), redraw: vi.fn() };
  const reader = new ChatReader(controller, host, () => true);

  const read = vi
    .spyOn(controller.taskActions.unread, "readThrough")
    .mockResolvedValue();

  reader.update();
  reader.showList(19);
  read.mockClear();

  transport.handler = (name) =>
    name === "view.chat"
      ? {
          items: [
            {
              kind: "note",
              note: "failure",
              text: "Stopped",
              id: "new",
              event_id: 1,
              timestamp: "",
            },
          ],
          next_cursor: 1,
        }
      : undefined;

  await controller.refresh();
  const history = controller.getSnapshot().chat;
  expect(history?.cursor).toBe(1);
  await controller.selection.select("one");
  await vi.advanceTimersByTimeAsync(200);
  expect(controller.getSnapshot().chat).toBe(history);

  expect(host.scrollTo).toHaveBeenCalledExactlyOnceWith(
    { key: READING_POSITION },
    "start",
  );

  expect(reader.restoreRow).toBe(19);
  reader.drawn(19);
  expect(read).not.toHaveBeenCalled();
  reader.showLatest();
  expect(read).toHaveBeenCalledWith(expect.objectContaining({ id: "one" }), 1);
});
