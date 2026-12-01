// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import { expect, onTestFinished, test } from "vitest";

import type { TaskSessionDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { TaskDeletionDetails } from "./task-deletion-details.tsx";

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

    const view = render(
      <TaskDeletionDetails
        preview={{
          includeSession: true,
          ...(session.tree ? { includesSessionTree: true } : {}),
          sessionDeletion: { available: true },
          tasks: [
            {
              id: "task",
              title: "Example",
              repository: "/repo",
              branch: "task/example",
              session,
            },
          ],
        }}
        checking={false}
        disabled={false}
        onRefresh={() => {}}
      />,
    );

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

  const view = render(
    <TaskDeletionDetails
      preview={{
        tasks,
        includeSession: true,
        includesSessionTree: true,
        sessionDeletion: { available: true },
      }}
      checking={false}
      disabled={false}
      onRefresh={() => {}}
    />,
  );

  const counts = within(view.getByRole("list", { name: "Will be removed" }));
  expect(counts.getByText("1 session tree")).toBeTruthy();

  expect(
    view.getByText(/including any added before deletion finishes/),
  ).toBeTruthy();

  expect(view.getAllByText("Provider session already removed")).toHaveLength(1);
});
