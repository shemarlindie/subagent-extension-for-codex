import { and, eq, gt, lte, sql, type SQL } from "drizzle-orm";

import {
  TURN_CLOSE_STOPS,
  TURN_CLOSING_EVENTS,
  type ActivityPage,
  type TurnActivityPage,
} from "../../../../shared/tasks/activity/activity-tail.ts";
import type { Task } from "../../../../shared/tasks/model.ts";
import { ActivityWindow, mergedWindow, type Tally } from "./activity-window.ts";
import type { ReadWork } from "./read-metrics.ts";
import { events, serviceTurn } from "./schema.ts";
import type { Store } from "./store.ts";

/** Maximum number of tasks with a cached tally. */
const TALLY_CACHE_SIZE = 32;

/** Codex can record earlier activity late, from history reads. */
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
    return this.store.reads.measure("activity_latest", (work) =>
      this.readWindow(task, after, work),
    );
  }

  /** Late child events carry their parent turn even after its ordinary delivery range closes. */
  turn(task: Task, turn: number): TurnActivityPage {
    return this.store.reads.measure("activity_turn", (work) => {
      const after = turn === 1 ? 0 : (this.turnClose(task.id, turn - 1) ?? 0);
      const through = this.turnClose(task.id, turn) ?? Number.MAX_SAFE_INTEGER;

      if (!chronological(task)) {
        const belongs = lte(events.id, through);

        return { turn, ...this.readWindow(task, after, work, belongs) };
      }

      work.cache = "none";

      // Read unassigned deliveries by ID range and assignments by index, so later turns add no cost.
      const window = mergedWindow(
        this.store.database,
        task.id,
        after,
        [
          sql`${events.id} <= ${through} and ${serviceTurn} is null`,
          eq(serviceTurn, turn),
        ],
        work,
      );

      work.rows = window.events.length;

      return {
        turn,
        events: window.events,
        ...(window.dropped && { dropped: window.dropped }),
      };
    });
  }

  private readWindow(
    task: Task,
    after: number,
    work: ReadWork,
    belongs?: SQL,
  ): ActivityPage {
    const byTime = chronological(task);
    const range = belongs && and(gt(events.id, after), belongs);

    const window = new ActivityWindow(
      this.store.database,
      task.id,
      byTime,
      range,
    );

    const start = window.start();
    const previous = belongs ? undefined : this.tallies.get(task.id);

    const through =
      !belongs && byTime ? this.store.lastEventId(task.id) : undefined;

    const summary = window.dropped(work, start, previous, through);

    work.cache = "none";

    if (!belongs && (!byTime || start)) {
      work.cache = previous ? "hit" : "miss";

      this.keepTally(task.id, {
        through: through ?? 0,
        before: start,
        summary,
      });
    }

    const visible = window.after(after, start);
    work.rows = visible.length;

    return {
      events: visible,
      ...(through !== undefined && { next_cursor: through }),
      ...(summary && { dropped: summary }),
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
