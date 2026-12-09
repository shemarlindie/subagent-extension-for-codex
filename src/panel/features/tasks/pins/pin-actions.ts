import type { PinResult, TaskPin } from "../../../../core/shared/tasks/pins.ts";
import type { Snapshot, Task } from "../../../app/state/types.ts";
import {
  quote,
  type UndoEntry,
  type UndoRecorder,
} from "../../../app/state/undo-history.ts";
import {
  settleTaskBatches,
  TASK_BATCH_LIMIT,
  taskBatchWarning,
  type TaskBatchFailure,
} from "../controls/task-batches.ts";
import { isPinned, pinnedTasks, topPositions } from "./pin-order.ts";

interface PinContext {
  snapshot(): Snapshot;
  closed(): boolean;
  patch(patch: Partial<Snapshot>): void;
  tool<T>(name: string, args: Record<string, unknown>): Promise<T>;
  /** Remembers changes the user can undo. */
  undo: UndoRecorder;
}

export type PinOutcome = PinResult & { failure?: TaskBatchFailure };

/** A planned pin change, with the task as it was when the change started. */
type PinChange = { task: Task; position: number | null };

const EMPTY: PinOutcome = { task_ids: [], skipped: [] };

/** Names the changed tasks for the undo history. */
function pinLabel(verb: string, tasks: Task[]) {
  const title = tasks.length === 1 && tasks[0]?.title;

  return `${verb} ${title ? quote(title) : `${tasks.length} tasks`}`;
}

/**
 * Pins, moves and unpins tasks in the task list's Pinned group. Like
 * archiving, these show at once without making the panel busy, and the next
 * refresh corrects anything a failure leaves behind. Undo puts each task back
 * where it was.
 */
export class PinActions {
  constructor(private context: PinContext) {}

  /** Pins tasks above the other pinned tasks, in the order given, or unpins them. */
  setPinned(tasks: Task[], pin: boolean) {
    return this.change(pin ? "Pinned" : "Unpinned", !pin, (listed) => {
      // Earlier changes may have changed these tasks while this one waited.
      const changing = tasks
        .map((task) => listed.find((t) => t.id === task.id) ?? task)
        .filter((task) => isPinned(task) !== pin);

      const positions = topPositions(pinnedTasks(listed), changing.length);

      return changing.map((task, index) => ({
        task,
        position: pin ? (positions[index] ?? 0) : null,
      }));
    });
  }

  /** Moves a pinned task to `position` in the Pinned group. */
  move(task: Task, position: number) {
    return this.change("Moved", false, (listed) => [
      { task: listed.find((t) => t.id === task.id) ?? task, position },
    ]);
  }

  /** Pins tasks again at earlier places without recording it, as undoing their archive does. */
  restore(pins: TaskPin[]) {
    return this.apply(pins);
  }

  /**
   * Plans a change from the listed tasks once earlier changes finish, applies
   * it and remembers what the service changed.
   */
  private change(
    verb: string,
    toast: boolean,
    plan: (listed: Task[]) => PinChange[],
  ): Promise<PinOutcome> {
    if (this.context.closed()) return Promise.resolve(EMPTY);

    let changes: PinChange[] = [];

    const pins = (from: "before" | "after") =>
      changes.map(({ task, position }) => ({
        task_id: task.id,
        position: from === "after" ? position : (task.pin_position ?? null),
      }));

    const entry: UndoEntry = {
      label: "",
      toast,
      undo: () => this.replay(pins("before")),
      redo: () => this.replay(pins("after")),
    };

    return this.context.undo.change(
      async () => {
        changes = plan(this.context.snapshot().tasks);

        return changes.length ? this.apply(pins("after")) : EMPTY;
      },
      (result) => {
        if (!result.task_ids.length) return undefined;

        changes = changes.filter(({ task }) =>
          result.task_ids.includes(task.id),
        );

        const tasks = changes.map(({ task }) => task);

        return Object.assign(entry, {
          label: pinLabel(verb, tasks),
          items: tasks.length > 1 ? tasks.map((task) => task.title) : undefined,
        });
      },
    );
  }

  private async replay(pins: TaskPin[]) {
    const result = await this.apply(pins);
    const warning = taskBatchWarning(result.skipped.length, result.failure);

    if (!result.task_ids.length) {
      throw new Error(warning || "No tasks could be changed.");
    }

    return warning ? { warning } : undefined;
  }

  /** Shows the pins at once, then puts back those the service didn't change. */
  private async apply(pins: TaskPin[]): Promise<PinOutcome> {
    const ids = new Set(pins.map((pin) => pin.task_id));

    const before = new Map(
      this.context
        .snapshot()
        .tasks.filter((task) => ids.has(task.id))
        .map((task) => [task.id, task.pin_position]),
    );

    this.show(pins.map((pin) => [pin.task_id, pin.position ?? undefined]));

    const { changed, failure } = await settleTaskBatches(
      pins,
      TASK_BATCH_LIMIT,
      (batch) =>
        this.context.tool<PinResult>("app_set_task_pins", { pins: batch }),
    );

    const task_ids = changed.flatMap((result) => result.task_ids);
    const skipped = changed.flatMap((result) => result.skipped);

    this.show([...before].filter(([id]) => !task_ids.includes(id)));

    if (failure && !changed.length) throw failure.error;

    return { task_ids, skipped, ...(failure ? { failure } : {}) };
  }

  /** Replaces listed tasks' pin positions; undefined unpins. */
  private show(positions: [string, number | undefined][]) {
    if (this.context.closed() || !positions.length) return;
    const changed = new Map(positions);
    const { tasks } = this.context.snapshot();

    this.context.patch({
      tasks: tasks.map((task) => {
        if (!changed.has(task.id)) return task;
        const { pin_position: _pinned, ...rest } = task;
        const position = changed.get(task.id);

        return position === undefined
          ? rest
          : { ...rest, pin_position: position };
      }),
    });
  }
}
