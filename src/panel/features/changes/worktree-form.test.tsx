// @vitest-environment jsdom
import { Dialog } from "@base-ui/react/dialog";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";

import { ControllerContext } from "../../app/state/controller-context.tsx";
import { Controller } from "../../app/state/controller.ts";
import type { Task, Transport } from "../../app/state/types.ts";
import type { WorktreeRemoval } from "./types.ts";
import { worktreeDialog } from "./worktree-form.tsx";

const task = {
  id: "task-1",
  branch: "agent/task-1",
  workspace_strategy: "worktree",
} as Task;

test("after a crash, removal confirms the crash, then asks again until the confirmed changes are current", async () => {
  onTestFinished(cleanup);

  const controller = new Controller(
    { embedded: true, dispose() {} } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(() => controller.dispose());
  vi.spyOn(controller, "refresh").mockResolvedValue(undefined);
  vi.spyOn(controller.changes, "loadChanges").mockResolvedValue(undefined);
  vi.spyOn(controller.changes, "loadCounts").mockResolvedValue(undefined);

  const results: WorktreeRemoval[] = [
    { status: "uncommitted", files: ["a.ts"], changes_version: "v1" },
    { status: "uncommitted", files: ["a.ts", "b.ts"], changes_version: "v2" },
    { status: "removed" },
  ];

  const tool = vi
    .spyOn(controller, "tool")
    .mockImplementation(async () => results.shift());

  controller.open({
    kind: "worktree",
    action: "remove",
    task,
    warning: "Claude exited unexpectedly.",
    crashTurn: 3,
  });

  const dialog = controller.getSnapshot().dialog;
  if (dialog?.kind !== "worktree") throw new Error("No worktree dialog");

  const view = render(
    <ControllerContext.Provider value={controller}>
      <Dialog.Root open>{worktreeDialog.render(dialog)}</Dialog.Root>
    </ControllerContext.Provider>,
  );

  const submit = async (label: string) => {
    fireEvent.click(await view.findByRole("button", { name: label }));
    await waitFor(() => expect(controller.getSnapshot().busy).toBe(false));
  };

  await submit("Remove worktree");
  await view.findByText("a.ts");
  await submit("Discard changes and remove");
  await view.findByText("b.ts");
  expect(controller.getSnapshot().dialog).toBeDefined();
  await submit("Discard changes and remove");

  expect(tool.mock.calls.map(([, args]) => args)).toEqual([
    {
      task_id: task.id,
      force: false,
      crash_turn: 3,
      changes_version: undefined,
    },
    { task_id: task.id, force: true, crash_turn: 3, changes_version: "v1" },
    { task_id: task.id, force: true, crash_turn: 3, changes_version: "v2" },
  ]);

  expect(controller.getSnapshot().dialog).toBeUndefined();
});
