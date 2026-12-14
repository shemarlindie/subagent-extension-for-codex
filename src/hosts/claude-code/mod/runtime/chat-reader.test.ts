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
  let page = "desk";

  const reader = new ChatReader(
    controller,
    host,
    () => true,
    () => page,
  );

  controller.subscribe(() => reader.update());

  const read = vi
    .spyOn(controller.taskActions.unread, "readThrough")
    .mockResolvedValue();

  reader.update();
  expect(read).not.toHaveBeenCalled();
  page = "conversation";
  reader.update();
  reader.cover(19);
  page = "desk";
  reader.update();
  controller.selection.showList();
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
  await controller.selection.select("one");
  expect(read).not.toHaveBeenCalled();
  page = "conversation";
  reader.update();
  await vi.advanceTimersByTimeAsync(200);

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
