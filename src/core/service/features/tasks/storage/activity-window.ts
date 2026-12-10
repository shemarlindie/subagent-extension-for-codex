import { and, desc, eq, gt, sql, type SQL } from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import {
  addDropped,
  compareActivityTime,
  EVENT_TAIL_SIZE,
  type DroppedSummary,
} from "../../../../shared/tasks/activity/activity-tail.ts";
import type { Database } from "../../../platform/database/database.ts";
import { EVENT_PAGE_SIZE, readEvents } from "./event-records.ts";
import type { ReadWork } from "./read-metrics.ts";
import { events, taskKey } from "./schema.ts";

/** Native time with receipt time as a fallback. Must match the events_task_occurred index. */
const occurrence = sql<string>`coalesce(${events.occurred_at}, ${events.timestamp})`;

/** ID-ordered windows need no time key. */
type WindowKey = { id: number; at: string | null };

function comparedTo(operator: "<" | ">" | ">=", key: WindowKey) {
  const op = sql.raw(operator);
  if (key.at === null) return sql`${events.id} ${op} ${key.id}`;
  const time = sql.raw(operator === "<" ? "<" : ">");

  return sql`(${occurrence} ${time}= ${key.at} and (${occurrence} ${time} ${key.at} or ${events.id} ${op} ${key.id}))`;
}

/** Dropped events already counted for one task. */
export type Tally = {
  /** Last delivery checked for dropped events. */
  through: number;
  /** Start of the chronological window at the last count. */
  before?: WindowKey;
  summary?: DroppedSummary;
};

/** Read a bounded event stream using its delivery or occurrence index. */
export class ActivityWindow {
  constructor(
    private database: Database,
    private taskId: string,
    private byTime: boolean,
    private range?: SQL,
  ) {}

  start(): WindowKey | undefined {
    return this.database.orm
      .select({ id: events.id, at: this.byTime ? occurrence : sql<null>`null` })
      .from(events)
      .where(and(eq(events.task_key, taskKey(this.taskId)), this.range))
      .orderBy(...this.order(this.byTime).map((column) => desc(column)))
      .limit(1)
      .offset(EVENT_TAIL_SIZE - 1)
      .get();
  }

  private order(byTime: boolean) {
    return byTime ? [occurrence, events.id] : [events.id];
  }

  /** Return new deliveries within the selected window in cursor order. */
  after(after: number, start?: WindowKey) {
    const byTime = this.byTime && !this.range;

    const visible = this.read(
      and(gt(events.id, after), start && comparedTo(">=", start)),
      byTime,
    );

    return byTime ? visible.sort((a, b) => a.id - b.id) : visible;
  }

  /** Extend the summary with displaced rows and new deliveries older than the previous window. */
  dropped(
    work: ReadWork,
    start: WindowKey | undefined,
    previous?: Tally,
    through?: number,
  ) {
    let summary = previous?.summary;
    if (!start) return summary;
    const before = previous?.before;

    if (!before || before.id !== start.id) {
      summary = this.tally(
        work,
        summary,
        and(comparedTo("<", start), before && comparedTo(">=", before)),
        this.byTime && !this.range,
      );
    }

    if (before && this.byTime && through !== previous.through) {
      summary = this.tally(
        work,
        summary,
        and(gt(events.id, previous.through), comparedTo("<", before)),
        false,
      );
    }

    return summary;
  }

  private read(filter?: SQL, byTime = this.byTime): Event[] {
    return readEvents(
      this.database.orm,
      this.taskId,
      and(this.range, filter),
      EVENT_PAGE_SIZE,
      this.order(byTime),
    );
  }

  /** Count each dropped event once, paging in index order. */
  private tally(
    work: ReadWork,
    summary: DroppedSummary | undefined,
    range: SQL | undefined,
    byTime: boolean,
  ) {
    let cursor: SQL | undefined;

    for (;;) {
      const page = this.read(and(range, cursor), byTime);
      work.tally_rows += page.length;
      summary = addDropped(summary, page, this.byTime);
      const last = page.at(-1);
      if (!last || page.length < EVENT_PAGE_SIZE) return summary;

      cursor = comparedTo(">", {
        id: last.id,
        at: byTime ? (last.occurred_at ?? last.timestamp) : null,
      });
    }
  }
}

/**
 * Keep the newest events after a delivery across disjoint ranges by occurrence
 * time, and tally the rest. Each range pages in delivery order on its own index.
 */
export function mergedWindow(
  database: Database,
  taskId: string,
  after: number,
  ranges: SQL[],
  work: ReadWork,
) {
  let visible: Event[] = [];
  let dropped: DroppedSummary | undefined;

  for (const range of ranges) {
    for (let cursor = after; ;) {
      const page = readEvents(
        database.orm,
        taskId,
        and(range, gt(events.id, cursor)),
        EVENT_PAGE_SIZE,
      );

      const last = page.at(-1);
      if (!last) break;
      cursor = last.id;

      // Once displaced from the newest window, an event can be tallied permanently.
      const ordered = visible.concat(page).sort(compareActivityTime);
      visible = ordered.splice(-EVENT_TAIL_SIZE);
      work.tally_rows += ordered.length;
      dropped = addDropped(dropped, ordered, true);
      if (page.length < EVENT_PAGE_SIZE) break;
    }
  }

  return { events: visible.sort((a, b) => a.id - b.id), dropped };
}
