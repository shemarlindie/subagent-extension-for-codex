import type {
  PreviewTask,
  TaskPreviews,
} from "../../../../core/shared/tasks/task-previews.ts";
import { rowFilter } from "../../../../panel/features/tasks/list/selectors.ts";

/** One Desktop conversation, independent of pane filters and paging. */
export class Previews {
  private snapshot?: TaskPreviews;
  busy = false;
  pinned?: string;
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

  pin(id: string) {
    if (!this.task(id)) return;
    this.pinned = this.pinned === id ? undefined : id;
    this.select();
  }

  task(id: string) {
    return this.snapshot?.tasks.find((task) => task.id === id);
  }

  /** Prefer the pin, then attention, unread results and ongoing work. */
  private select() {
    const tasks = this.snapshot?.tasks;
    const pinned = this.pinned && this.task(this.pinned);
    if (!pinned) this.pinned = undefined;

    this.summary =
      pinned ||
      tasks?.find((task) => rowFilter(task.kind) === "attention") ||
      tasks?.find((task) => task.unread && !task.busy) ||
      tasks?.find((task) => rowFilter(task.kind) === "active");

    this.redraw();
  }
}
