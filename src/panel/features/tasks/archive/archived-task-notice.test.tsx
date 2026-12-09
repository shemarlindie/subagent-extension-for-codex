// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onTestFinished, test, vi } from "vitest";

import { ControllerContext } from "../../../app/state/controller-context.tsx";
import { Controller } from "../../../app/state/controller.ts";
import type { Task, Transport } from "../../../app/state/types.ts";
import { ArchivedTaskNotice } from "./archived-task-notice.tsx";

const task = { id: "task-1", archived_at: "2026-12-05T15:42:00.000Z" } as Task;

test("the archived notice unarchives the open task", async () => {
  onTestFinished(cleanup);

  const controller = new Controller(
    { embedded: true, dispose() {} } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(() => controller.dispose());

  const toggle = vi
    .spyOn(controller.taskActions.archive, "toggle")
    .mockResolvedValue({ task_ids: [task.id], skipped: [] });

  const view = render(
    <ControllerContext.Provider value={controller}>
      <ArchivedTaskNotice task={task} />
    </ControllerContext.Provider>,
  );

  view.getByText("This task is archived.");
  const button = view.getByRole("button", { name: "Unarchive" });

  await userEvent.setup().click(button);

  assert.deepEqual(toggle.mock.calls, [[task]]);
});
