import {
  reorderPins,
  type PinResult,
  type TaskPin,
} from "../../../../core/shared/tasks/pins.ts";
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
import { pinnedTasks, restorePins } from "./pin-order.ts";

interface PinContext {
  snapshot(): Snapshot;
  closed(): boolean;
  patch(patch: Partial<Snapshot>): void;
  tool<T>(name: string, args: Record<string, unknown>): Promise<T>;
  /** Remembers changes the user can undo. */
  undo: UndoRecorder;
}

export type PinOutcome = PinResult & { failure?: TaskBatchFailure };

/** A planned change: the tasks it changes, and the pins that apply and undo it. */
type PinPlan = { tasks: Task[]; redo: TaskPin[]; undo: TaskPin[] };

const EMPTY: PinOutcome = { task_ids: [], skipped: [] };

/** Names the changed tasks for the undo history. */
function pinLabel(verb: string, tasks: Task[]) {
  const title = tasks.length === 1 && tasks[0]?.title;

  return `${verb} ${title ? quote(title) : `${tasks.length} tasks`}`;
}

/** The pinned task IDs among `tasks`, from first to last. */
const pinOrder = (tasks: Task[]) => pinnedTasks(tasks).map((task) => task.id);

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
      const order = pinOrder(listed);

      // Earlier changes may have changed these tasks while this one waited.
      const changing = tasks
        .map((task) => listed.find((t) => t.id === task.id) ?? task)
        .filter((task) => order.includes(task.id) !== pin);

      const ids = changing.map((task) => task.id);
      const unpin = ids.map((task_id) => ({ task_id, pinned: false }));

      if (!pin) {
        return { tasks: changing, redo: unpin, undo: restorePins(order, ids) };
      }

      // Each goes before the first pinned task, so they keep their order.
      const top = ids.map((task_id) => ({
        task_id,
        pinned: true,
        before: order[0],
      }));

      return { tasks: changing, redo: top, undo: unpin };
    });
  }

  /** Moves a pinned task just before the pinned task `before`, or last. */
  move(task: Task, before?: string) {
    return this.change("Moved", false, (listed) => ({
      tasks: [listed.find((t) => t.id === task.id) ?? task],
      redo: [{ task_id: task.id, pinned: true, before }],
      undo: restorePins(pinOrder(listed), [task.id]),
    }));
  }

  /** Applies pin changes without recording them, as undoing an archive does. */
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
    plan: (listed: Task[]) => PinPlan,
  ): Promise<PinOutcome> {
    if (this.context.closed()) return Promise.resolve(EMPTY);

    let planned: PinPlan = { tasks: [], redo: [], undo: [] };

    const entry: UndoEntry = {
      label: "",
      toast,
      undo: () => this.replay(planned.undo),
      redo: () => this.replay(planned.redo),
    };

    return this.context.undo.change(
      async () => {
        planned = plan(this.context.snapshot().tasks);

        return planned.redo.length ? this.apply(planned.redo) : EMPTY;
      },
      (result) => {
        if (!result.task_ids.length) return undefined;

        // Undo and redo only what the service changed.
        const changed = (pins: TaskPin[]) =>
          pins.filter((pin) => result.task_ids.includes(pin.task_id));

        const tasks = planned.tasks.filter((task) =>
          result.task_ids.includes(task.id),
        );

        planned = {
          tasks,
          redo: changed(planned.redo),
          undo: changed(planned.undo),
        };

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

  /** Shows the pins at once, and puts the order back if the service fails. */
  private async apply(pins: TaskPin[]): Promise<PinOutcome> {
    const order = pinOrder(this.context.snapshot().tasks);
    this.show(reorderPins(order, pins));

    const { changed, failure } = await settleTaskBatches(
      pins,
      TASK_BATCH_LIMIT,
      (batch) =>
        this.context.tool<PinResult>("app_set_task_pins", { pins: batch }),
    );

    if (failure) this.show(order);
    if (failure && !changed.length) throw failure.error;

    return {
      task_ids: changed.flatMap((result) => result.task_ids),
      skipped: changed.flatMap((result) => result.skipped),
      ...(failure ? { failure } : {}),
    };
  }

  /** Numbers the listed tasks in `order` from 0, and unpins the others. */
  private show(order: string[]) {
    if (this.context.closed()) return;
    const { tasks } = this.context.snapshot();

    this.context.patch({
      tasks: tasks.map((task) => {
        const index = order.indexOf(task.id);
        const position = index < 0 ? undefined : index;
        if (position === task.pin_position) return task;
        const { pin_position: _pinned, ...rest } = task;

        return position === undefined
          ? rest
          : { ...rest, pin_position: position };
      }),
    });
  }
}
