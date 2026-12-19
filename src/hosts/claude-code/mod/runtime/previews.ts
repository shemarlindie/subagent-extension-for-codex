import type {
  PreviewTask,
  TaskPreviews,
} from "../../../../core/shared/tasks/task-previews.ts";
import { rowFilter } from "../../../../panel/features/tasks/list/selectors.ts";

/** One Desktop conversation, independent of pane filters and paging. */
export class Previews {
  private snapshot?: TaskPreviews;
  busy = false;

  /**
   * The task kept in the preview above the composer. It lasts only while this
   * pane runs and differs from the task's Pin, which the service stores and the
   * task list shows under Pinned.
   */
  composerPin?: string;

  summary?: PreviewTask;

  constructor(
    readonly session: string,
    private redraw: () => void,
  ) {}

  get target() {
    return { conversation_id: this.session, hash: this.snapshot?.hash };
  }

  receive(snapshot: TaskPreviews) {
    this.snapshot = snapshot;
    this.busy = snapshot.tasks.some((task) => task.busy);
    this.select();
  }

  /** Keeps a task in the composer preview, or releases it. */
  toggleComposerPin(id: string) {
    if (!this.task(id)) return;
    this.composerPin = this.composerPin === id ? undefined : id;
    this.select();
  }

  task(id: string) {
    return this.snapshot?.tasks.find((task) => task.id === id);
  }

  /** Prefer the composer pin, then attention, unread results and ongoing work. */
  private select() {
    const tasks = this.snapshot?.tasks;
    const kept = this.composerPin && this.task(this.composerPin);
    if (!kept) this.composerPin = undefined;

    this.summary =
      kept ||
      tasks?.find((task) => rowFilter(task.kind) === "attention") ||
      tasks?.find((task) => task.unread && !task.busy) ||
      tasks?.find((task) => rowFilter(task.kind) === "active");

    this.redraw();
  }
}
