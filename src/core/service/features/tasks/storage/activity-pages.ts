import { and, eq, gt, isNull, lte } from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import {
  addDropped,
  compareActivityTime,
  EVENT_TAIL_SIZE,
  TURN_CLOSE_STOPS,
  TURN_CLOSING_EVENTS,
  type ActivityPage,
  type DroppedSummary,
  type TurnActivityPage,
} from "../../../../shared/tasks/activity/activity-tail.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import {
  comparedTo,
  matchingEvents,
  occurrenceKey,
  occurrenceWindowStart,
  type OccurrenceKey,
} from "./occurrence-order.ts";
import type { ReadWork } from "./read-metrics.ts";
import { events, serviceTurn } from "./schema.ts";
import type { Store } from "./store.ts";

/** Maximum number of tasks with a cached tally. */
const TALLY_CACHE_SIZE = 32;

/** Dropped events already counted for one task. */
type Tally = {
  /** Last delivery checked for dropped events. */
  through: number;
  /** Start of the chronological window at the last count. */
  before?: OccurrenceKey;
  summary?: DroppedSummary;
};

type Window = Pick<ActivityPage, "events" | "dropped">;

/** Codex can deliver earlier activity during recovery. */
const chronological = (task: Task) => task.provider === "codex";

/** Reads bounded Activity windows and counts earlier events. Callers verify task ownership. */
export class ActivityPages {
  private tallies = new Map<string, Tally>();

  constructor(private readonly store: Store) {}

  /**
   * Returns new deliveries in the latest window. For Codex, pass next_cursor
   * to the next poll even when the page contains no events.
   */
  page(task: Task, after: number): ActivityPage {
    return this.store.reads.measure("activity_latest", (work) => {
      const page = chronological(task)
        ? this.occurrencePage(task.id, after, work)
        : this.deliveryPage(task.id, after, work);

      work.rows = page.events.length;

      return page;
    });
  }

  /**
   * Reads the latest events in one turn. Closing events set the delivery bounds.
   * An open turn extends through the latest delivery.
   */
  turn(task: Task, turn: number): TurnActivityPage {
    return this.store.reads.measure("activity_turn", (work) => {
      work.cache = "none";

      const after = turn === 1 ? 0 : (this.turnClose(task.id, turn - 1) ?? 0);
      const through = this.turnClose(task.id, turn) ?? Number.MAX_SAFE_INTEGER;

      const { events, dropped } = chronological(task)
        ? this.occurrenceRange(task.id, turn, after, through, work)
        : this.deliveryRange(task.id, after, through, work);

      work.rows = events.length;

      return { turn, events, ...(dropped ? { dropped } : {}) };
    });
  }

  private deliveryPage(id: string, after: number, work: ReadWork): Window {
    const start = this.store.eventWindowStart(id, EVENT_TAIL_SIZE);
    const tally = this.cachedTally(id, work);

    const { summary, last } = tallyPages(tally.summary, work, (read) =>
      this.store.taskEvents(id, read?.id ?? tally.through, start),
    );

    this.keepTally(id, { through: last?.id ?? tally.through, summary });

    return {
      events: this.store.taskEvents(id, Math.max(after, start - 1)),
      ...(summary ? { dropped: summary } : {}),
    };
  }

  private occurrencePage(id: string, after: number, work: ReadWork) {
    const { database } = this.store;
    const through = this.store.lastEventId(id);
    const start = occurrenceWindowStart(database, id, EVENT_TAIL_SIZE);
    const dropped = start && this.occurrenceTally(id, start, through, work);

    // Use the time index to read the window, then return events in delivery order.
    const window = matchingEvents(
      database,
      id,
      and(gt(events.id, after), start && comparedTo(">=", start)),
      "occurrence",
    );

    return {
      events: window.sort((a, b) => a.id - b.id),
      // A late delivery outside the window still advances the cursor.
      next_cursor: through,
      ...(dropped ? { dropped } : {}),
    } satisfies ActivityPage;
  }

  private deliveryRange(
    id: string,
    after: number,
    through: number,
    work: ReadWork,
  ): Window {
    const start = this.store.rangeWindowStart(
      id,
      after,
      through,
      EVENT_TAIL_SIZE,
    );

    const { summary } = tallyPages(undefined, work, (read) =>
      this.store.taskEvents(id, read?.id ?? after, start),
    );

    return {
      events: this.store.taskEvents(id, start - 1, through + 1),
      ...(summary ? { dropped: summary } : {}),
    };
  }

  private occurrenceRange(
    id: string,
    turn: number,
    after: number,
    through: number,
    work: ReadWork,
  ): Window {
    let visible: Event[] = [];
    let dropped: DroppedSummary | undefined;

    // Unassigned deliveries stay within the turn. Assigned children can arrive later.
    for (const filter of [
      and(lte(events.id, through), isNull(serviceTurn)),
      eq(serviceTurn, turn),
    ]) {
      let cursor = after;

      for (;;) {
        const page = matchingEvents(
          this.store.database,
          id,
          and(gt(events.id, cursor), filter),
          "id",
        );

        const last = page.at(-1);
        if (!last) break;
        cursor = last.id;

        // Once displaced from the newest window, an event can be tallied permanently.
        const ordered = visible.concat(page).sort(compareActivityTime);
        visible = ordered.splice(-EVENT_TAIL_SIZE);
        dropped = addDropped(dropped, ordered, true);
      }
    }

    work.tally_rows = dropped?.count ?? 0;

    return { events: visible.sort((a, b) => a.id - b.id), dropped };
  }

  /**
   * The id of the event that closes a turn, as `turnCloseIndex` finds it:
   * its closing status event, or its `task.turn_ended` when none follows.
   */
  private turnClose(taskId: string, turn: number) {
    const ended = this.store.turnEnded(taskId, turn);
    if (ended === undefined) return undefined;

    const next = this.store.nextEventOfType(taskId, ended, [
      ...TURN_CLOSING_EVENTS,
      ...TURN_CLOSE_STOPS,
    ]);

    return next && TURN_CLOSING_EVENTS.includes(next.type) ? next.id : ended;
  }

  /** Updates the dropped tally through the latest delivery and window start. */
  private occurrenceTally(
    id: string,
    start: OccurrenceKey,
    through: number,
    work: ReadWork,
  ) {
    const tally = this.cachedTally(id, work);
    const { before } = tally;

    // Count events displaced as the window moves forward.
    let { summary } = tallyPages(
      tally.summary,
      work,
      (read) =>
        matchingEvents(
          this.store.database,
          id,
          and(
            read
              ? comparedTo(">", occurrenceKey(read))
              : before && comparedTo(">=", before),
            comparedTo("<", start),
          ),
          "occurrence",
        ),
      true,
    );

    // A late delivery can also land before the previous window.
    if (before) {
      ({ summary } = tallyPages(
        summary,
        work,
        (read) =>
          matchingEvents(
            this.store.database,
            id,
            and(
              gt(events.id, read?.id ?? tally.through),
              comparedTo("<", before),
            ),
            "id",
          ),
        true,
      ));
    }

    this.keepTally(id, { through, before: start, summary });

    return summary;
  }

  private cachedTally(id: string, work: ReadWork): Tally {
    const tally = this.tallies.get(id);
    work.cache = tally ? "hit" : "miss";

    return tally ?? { through: 0 };
  }

  private keepTally(id: string, tally: Tally) {
    // Re-inserting keeps the map ordered by last use, so the oldest is evicted.
    this.tallies.delete(id);
    this.tallies.set(id, tally);

    const [oldest] = this.tallies.keys();

    if (oldest && this.tallies.size > TALLY_CACHE_SIZE) {
      this.tallies.delete(oldest);
    }
  }
}

/** Extends the tally until read returns an empty page. Resume after the last event returned. */
function tallyPages(
  summary: DroppedSummary | undefined,
  work: ReadWork,
  read: (last: Event | undefined) => Event[],
  codex = false,
) {
  let last: Event | undefined;

  for (;;) {
    const page = read(last);
    if (!page.length) return { summary, last };

    work.tally_rows += page.length;
    summary = addDropped(summary, page, codex);
    last = page.at(-1);
  }
}
