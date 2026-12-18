import { expect, test } from "vitest";

import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { listPages, type ListBlock, type ListHeights } from "./list-pages.ts";

const tasks = (...ids: string[]) => ids.map((id) => ({ id }) as Task);

/** Every row takes one unless a test says otherwise. */
const heights: ListHeights = {
  room: 4,
  section: 1,
  group: 1,
  note: 0,
  task: 1,
  line: 0,
  viewAll: 1,
  gap: 0,
};

const layout = (
  blocks: (Partial<ListBlock> & { name: string })[],
  changes: Partial<ListHeights>,
) =>
  listPages(
    blocks.map((block) => ({
      heading: "section" as const,
      tasks: [],
      lines: () => [],
      ...block,
    })),
    { ...heights, ...changes },
  ).map((page) =>
    page.map(({ block, tasks, pending, last }) =>
      [
        block.name,
        ...tasks.map((task) => task.id),
        ...(pending ? ["loading"] : []),
        ...(last ? ["end"] : []),
      ].join(" "),
    ),
  );

test("pages repeat a split block's title and never end on a title alone", () => {
  expect(
    layout(
      [
        { name: "A", tasks: tasks("1", "2", "3", "4") },
        { name: "B", tasks: tasks("5", "6") },
        { name: "closed", tasks: [] },
      ],
      { room: 4 },
    ),
  ).toEqual([["A 1 2 3"], ["A 4 end", "B 5"], ["B 6 end", "closed end"]]);

  // Room for one row is left after A, which a closed group fills and an open one can't.
  expect(
    layout(
      [
        { name: "A", tasks: tasks("1", "2") },
        { name: "B", tasks: tasks("3") },
      ],
      { room: 4 },
    ),
  ).toEqual([["A 1 2 end"], ["B 3 end"]]);
});

test("pages count older tasks and the View all row before they load", () => {
  expect(
    layout([{ name: "A", tasks: tasks("1", "2", "3"), unloaded: 3 }], {
      room: 3,
    }),
  ).toEqual([["A 1 2"], ["A 3 loading"], ["A loading end"]]);

  expect(
    layout([{ name: "A", tasks: tasks("1", "2"), viewAll: true }], { room: 3 }),
  ).toEqual([["A 1 2"], ["A end"]]);
});

test("pages count each row's own height and the gaps between blocks", () => {
  const blocks = [
    {
      name: "A",
      tasks: tasks("1", "2", "3"),
      lines: (task: Task) => (task.id === "2" ? ["waiting"] : []),
    },
    { name: "B", tasks: tasks("4") },
  ];

  const changes = { line: 0.5, gap: 0.5 };

  expect(layout(blocks, { ...changes, room: 7 })).toEqual([
    ["A 1 2 3 end", "B 4 end"],
  ]);

  expect(layout(blocks, { ...changes, room: 6.5 })).toEqual([
    ["A 1 2 3 end"],
    ["B 4 end"],
  ]);

  expect(layout(blocks, { ...changes, room: 4 })).toEqual([
    ["A 1 2"],
    ["A 3 end"],
    ["B 4 end"],
  ]);
});
