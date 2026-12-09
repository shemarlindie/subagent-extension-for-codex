import { expect, test } from "vitest";

import { pageReadCompleted } from "../../../core/shared/tasks/read-completed-pages.ts";
import { flush, setup, task } from "./controller-test-harness.ts";
import { filterCounts } from "./selectors.ts";
import type { Task } from "./types.ts";

const done = (n: number, title = "Review"): Task => ({
  ...task(`done_${String(n).padStart(2, "0")}`),
  status: "completed",
  title,
  created_at: `2026-01-01T00:${String(n).padStart(2, "0")}:00.000Z`,
});

test("Done pages read completed tasks, keeps loaded pages across refreshes and searches the rest", async (t) => {
  const { controller, transport } = setup(true);
  t.onTestFinished(() => controller.dispose());

  // 92 read completed tasks, newest first, as the service lists them.
  let tasks = Array.from({ length: 92 }, (_, i) =>
    done(91 - i, i === 80 ? "Fix the needle" : "Review"),
  );

  transport.handler = (name, args) => {
    if (name !== "app_list_tasks") return undefined;
    const search = (args.search as string | undefined) ?? "";

    const { ids, ...counts } = pageReadCompleted(
      tasks.map((item) => ({
        ...item,
        readCompleted: true,
        matches: item.title.toLowerCase().includes(search.toLowerCase()),
      })),
      new Set([...(args.include as string[]), tasks[0]?.id ?? ""]),
      args.read_completed === "page"
        ? {
            through: args.read_completed_through as never,
            page: args.read_completed_page as string | undefined,
            search,
          }
        : undefined,
    );

    return { tasks: tasks.filter((item) => ids.includes(item.id)), ...counts };
  };

  const loaded = () => controller.getSnapshot().tasks.length;
  const doneCount = () => filterCounts(controller.getSnapshot()).completed;

  // With nothing unfinished, the default filter is Done, so a page loads.
  await controller.start();
  await flush();
  expect(loaded()).toBe(25);
  expect(doneCount()).toBe(92);

  controller.readCompletedPaging.showMore("/repo/a");
  expect(controller.getSnapshot().readCompletedPages.loading).toBe("/repo/a");
  await flush();
  expect(loaded()).toBe(50);
  expect(controller.getSnapshot().readCompletedPages.loading).toBeUndefined();

  // A refresh keeps both pages and adds a newer task at the top.
  tasks = [done(92), ...tasks];
  await controller.refresh();
  expect(loaded()).toBe(51);
  expect(doneCount()).toBe(93);

  // Other filters read none of them.
  controller.setFilter("active");
  await controller.refresh();

  expect(
    transport.calls.findLast((call) => call.name === "app_list_tasks")?.args,
  ).toMatchObject({ read_completed: "none" });

  // A search reads its matches past the loaded pages once typing pauses.
  controller.setSearch("needle");
  await new Promise((resolve) => setTimeout(resolve, 300));
  await flush();

  expect(controller.getSnapshot().tasks.map((item) => item.id)).toContain(
    "done_11",
  );

  controller.setFilter("completed");
  expect(doneCount()).toBe(1);
});
