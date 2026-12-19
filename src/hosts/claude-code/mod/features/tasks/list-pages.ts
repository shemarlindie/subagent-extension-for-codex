import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { view } from "../../ui/view.ts";

/**
 * Desktop heights, in pane rows of about 20px. The mod can't measure what it
 * draws, so these come from the Desktop capture. Measure them again after
 * changing the height of a list row, the header, the list's controls or the
 * plan meter. Search fits too, since its field takes less than the plan meter.
 */
const DESKTOP = {
  /** A section's title, such as Pinned. */
  section: 1.4,
  /** A project's header. */
  group: 1.8,
  /** The note under Missing checkouts, wrapped in a narrow pane. */
  note: 3,
  /** A task's title. */
  task: 1.8,
  /** Each line under a task's title. */
  line: 0.85,
  viewAll: 2,
  /** The space between sections or projects. */
  gap: 0.6,
};

/** The header and filter above the list, and the page buttons and plan meter below. */
const AROUND = 10;

/** Spare room, so small differences don't push the footer out of view. */
const MARGIN = 1;

/** Enough for a title and three tasks. A smaller pane scrolls. */
const MIN_ROOM = 10;

/** Only Desktop scrolls the footer away, so other surfaces count 15 rows a page. */
const FIXED: ListHeights = {
  room: 15,
  section: 1,
  group: 1,
  note: 0,
  task: 1,
  line: 0,
  viewAll: 1,
  gap: 0,
};

/** The height of each kind of row, and the room a page has for them. */
export type ListHeights = typeof DESKTOP & { room: number };

export function listHeights(): ListHeights {
  const { surface, event } = view();
  if (surface !== "desktop") return FIXED;
  const room = event.props.scroll.bodyRows - AROUND - MARGIN;

  return { ...DESKTOP, room: Math.max(MIN_ROOM, room) };
}

/** A titled run of tasks, such as Recent or a project. */
export type ListBlock = {
  heading: "section" | "group";
  /** Explains the block under its title. */
  note?: boolean;
  tasks: Task[];
  /** The lines under a task's title. */
  lines: (task: Task) => string[];
  /** Older tasks that follow `tasks` once loaded. */
  unloaded?: number;
  /** Ends with a row that opens the rest. */
  viewAll?: boolean;
};

/** The rows of one block on one page. */
type PagePart<Block> = {
  block: Block;
  tasks: Task[];
  /** The page reaches tasks that still need loading. */
  pending: boolean;
  /** The block ends here. */
  last: boolean;
};

/**
 * Splits blocks into pages that fit the room. A title repeats where its block
 * continues and never ends a page alone. Older tasks count as one line each
 * until they load.
 */
export function listPages<Block extends ListBlock>(
  blocks: Block[],
  heights: ListHeights,
) {
  const pages: PagePart<Block>[][] = [];
  let page: PagePart<Block>[] = [];
  let free = 0;

  for (const block of blocks) {
    const { tasks, unloaded = 0 } = block;
    const title = heights[block.heading] + (block.note ? heights.note : 0);

    const rows = [
      ...tasks.map(
        (task) => heights.task + heights.line * block.lines(task).length,
      ),
      ...Array<number>(unloaded).fill(heights.task),
      ...(block.viewAll ? [heights.viewAll] : []),
    ];

    let from = 0;

    do {
      const first = title + (rows[from] ?? 0);

      if (!page.length || free < heights.gap + first) {
        page = [];
        pages.push(page);
        free = heights.room;
      } else {
        free -= heights.gap;
      }

      free -= first;
      let to = Math.min(from + 1, rows.length);

      for (; to < rows.length; to += 1) {
        const height = rows[to] ?? 0;
        if (free < height) break;
        free -= height;
      }

      page.push({
        block,
        tasks: tasks.slice(from, to),
        pending: unloaded > 0 && to > tasks.length,
        last: to === rows.length,
      });

      from = to;
    } while (from < rows.length);
  }

  return pages;
}
