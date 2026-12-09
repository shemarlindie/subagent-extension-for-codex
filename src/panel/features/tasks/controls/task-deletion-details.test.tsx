// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import { expect, onTestFinished, test } from "vitest";

import type {
  TaskDeletionPreview,
  TaskSessionDeletionTarget,
} from "../../../../core/shared/tasks/deletion-contract.ts";
import { ControllerContext } from "../../../app/state/controller-context.tsx";
import { Controller } from "../../../app/state/controller.ts";
import type { Transport } from "../../../app/state/types.ts";
import { TaskDeletionDetails } from "./task-deletion-details.tsx";

function removalDetails(tasks: TaskDeletionPreview["tasks"]) {
  const preview = {
    tasks,
    includeSession: true,
    sessionDeletion: { available: true },
  };

  const controller = new Controller(
    { embedded: true, dispose() {} } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(() => controller.dispose());

  return render(
    <ControllerContext.Provider value={controller}>
      <TaskDeletionDetails
        review={{
          preview,
          includeSession: true,
          checking: false,
          confirmation: undefined,
          error: undefined,
          reload: () => {},
        }}
        disabled={false}
        onIncludeSession={() => {}}
      />
    </ControllerContext.Provider>,
  );
}

test.each([
  { provider: "claude", id: "transcript", resources: [] },
  {
    provider: "codex",
    id: "root",
    resources: [],
    tree: { root: "root", children: ["child"], absent: true },
  },
] satisfies TaskSessionDeletionTarget[])(
  "retry lists only remaining local resources for $provider",
  (session) => {
    onTestFinished(cleanup);

    const view = removalDetails([
      {
        id: "task",
        title: "Example",
        repository: "/repo",
        branch: "task/example",
        session,
      },
    ]);

    const counts = within(view.getByRole("list", { name: "Will be removed" }));

    expect(
      counts.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["1 task", "1 branch"]);

    expect(view.getByText("Provider session already removed")).toBeTruthy();

    expect(
      view.queryByText(/including any added before deletion finishes/),
    ).toBeNull();

    const resources = within(
      view.getByRole("list", { name: "Resources to remove for Example" }),
    );

    expect(resources.getAllByRole("listitem")).toHaveLength(1);
    expect(resources.getByText("task/example")).toBeTruthy();

    if (session.tree) {
      const removed = within(
        view.getByRole("list", {
          name: "Already removed sessions for Example",
        }),
      );

      expect(removed.getByText("root")).toBeTruthy();
      expect(removed.getByText("child")).toBeTruthy();
    }
  },
);

test("mixed retry keeps whole-tree consent for the remaining live tree", () => {
  onTestFinished(cleanup);

  const tasks = ["gone", "live"].map((id) => ({
    id,
    title: id,
    repository: "/repo",
    session: {
      id,
      provider: "codex",
      resources: [],
      tree: {
        root: id,
        children: [],
        ...(id === "gone" ? { absent: true as const } : {}),
      },
    },
  }));

  const view = removalDetails(tasks);

  const counts = within(view.getByRole("list", { name: "Will be removed" }));
  expect(counts.getByText("1 session tree")).toBeTruthy();

  expect(
    view.getByText(/including any added before deletion finishes/),
  ).toBeTruthy();

  expect(view.getAllByText("Provider session already removed")).toHaveLength(1);
});

test("pending work of tasks the panel hasn't listed comes from the preview", () => {
  onTestFinished(cleanup);
  const target = { title: "Example", repository: "/repo" };

  const view = removalDetails([
    { ...target, id: "a", pending: { turn: true, queued: [] } },
    { ...target, id: "b", pending: { turn: false, queued: ["One", "Two"] } },
    { ...target, id: "c" },
  ]);

  expect(
    within(view.getByRole("list", { name: "Pending work" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Stop 1 turn", "Discard 2 queued messages"]);
});
