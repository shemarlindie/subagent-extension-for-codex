import { and, gt, lte } from "drizzle-orm";

import type { Event } from "../../../../shared/events/types.ts";
import {
  addDropped,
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
import { events } from "./schema.ts";
import type { Store } from "./store.ts";

/** How many tasks keep a tally. Each is a few counts, so this stays small. */
const TALLY_CACHE_SIZE = 32;

/**
 * The tally of a task's events outside its window, as of `through`, the
 * newest event it has seen. A Codex tally has counted the events that
 * happened before `before`, the window start it last counted up to.
 */
type Tally = {
  through: number;
  before?: OccurrenceKey;
  summary?: DroppedSummary;
};

type Window = Pick<ActivityPage, "events" | "dropped">;

/**
 * Codex activity is ordered by when each event happened, since native items
 * can arrive out of order. Other providers' activity is in delivery order.
 */
const chronological = (task: Task) => task.provider === "codex";

/**
 * A task's activity for the panel: the newest events after a cursor, and a
 * tally of the events older than the window. Tallies are kept per task and
 * extended as the log grows, so a poll counts only the events that are new,
 * not the whole history.
 *
 * A Codex window holds the latest events to happen, by native time with the
 * receipt time as fallback. A page returns them in delivery order, with
 * `next_cursor` past every event delivered, inside the window or not.
 */
export class ActivityPages {
  private tallies = new Map<string, Tally>();

  constructor(private readonly store: Store) {}

  /** A task's page. The caller has checked that the task belongs to its owner. */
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
   * One turn's activity: the events after the previous turn closed through
   * this turn's close, the newest EVENT_TAIL_SIZE of them with a tally of the
   * rest. A turn that has not ended runs to the newest event.
   */
  turn(task: Task, turn: number): TurnActivityPage {
    return this.store.reads.measure("activity_turn", (work) => {
      work.cache = "none";

      const after = this.turnClose(task.id, turn - 1) ?? 0;
      const through = this.turnClose(task.id, turn) ?? Number.MAX_SAFE_INTEGER;

      const { events, dropped } = chronological(task)
        ? this.occurrenceRange(task.id, after, through, work)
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
      // The window holds at most EVENT_TAIL_SIZE events, so one page covers it.
      events: this.store.taskEvents(id, Math.max(after, start - 1)),
      ...(summary ? { dropped: summary } : {}),
    };
  }

  private occurrencePage(id: string, after: number, work: ReadWork) {
    const { database } = this.store;
    const through = this.store.lastEventId(id);
    const start = occurrenceWindowStart(database, id, EVENT_TAIL_SIZE);
    const dropped = start && this.occurrenceTally(id, start, through, work);

    // Read in occurrence order, so the index seeks to the window's start.
    const window = matchingEvents(
      database,
      id,
      and(gt(events.id, after), start && comparedTo(">=", start)),
      "occurrence",
    );

    return {
      events: window.sort((a, b) => a.id - b.id),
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
      // The window holds at most EVENT_TAIL_SIZE events, so one page covers it.
      events: this.store.taskEvents(id, start - 1, through + 1),
      ...(summary ? { dropped: summary } : {}),
    };
  }

  private occurrenceRange(
    id: string,
    after: number,
    through: number,
    work: ReadWork,
  ): Window {
    const { database } = this.store;

    const start = occurrenceWindowStart(database, id, EVENT_TAIL_SIZE, {
      after,
      through,
    });

    const range = (from: number) =>
      and(gt(events.id, from), lte(events.id, through));

    const { summary } = start
      ? tallyPages(
          undefined,
          work,
          (read) =>
            matchingEvents(
              database,
              id,
              and(range(read?.id ?? after), comparedTo("<", start)),
              "id",
            ),
          true,
        )
      : {};

    return {
      // The window holds at most EVENT_TAIL_SIZE events, so one page covers it.
      events: matchingEvents(
        database,
        id,
        and(range(after), start && comparedTo(">=", start)),
        "id",
      ),
      ...(summary ? { dropped: summary } : {}),
    };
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

  /**
   * Counts the events that left a Codex window since the last count: those
   * that happened from the previous window start up to the new one, and
   * those delivered since that happened before the previous start.
   */
  private occurrenceTally(
    id: string,
    start: OccurrenceKey,
    through: number,
    work: ReadWork,
  ) {
    const tally = this.cachedTally(id, work);
    const { before } = tally;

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

/**
 * Adds every event `read` returns to a tally, a page at a time, passing it
 * the last event read so far. Also returns that last event.
 */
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
