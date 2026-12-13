import type { Controller } from "../../../../panel/app/state/controller.ts";
import type { Task, TaskList } from "../../../../panel/app/state/types.ts";
import { statusFilter } from "../../../../panel/features/tasks/list/selectors.ts";
import { sharedRequest } from "../../../../panel/shared/utils/shared-request.ts";

/** The current conversation's previews, independent of list filters and paging. */
export class Previews {
  private tasks = new Map<string, Task>();
  constructor(
    readonly session: string,
    private controller: Controller,
    private redraw: () => void,
  ) {}

  pinned?: string;

  pin(id: string) {
    this.pinned = this.pinned === id ? undefined : id;
    this.redraw();
  }

  /** A pin wins over a request for input, then the newest working task. */
  summary() {
    const tasks = [...this.tasks.values()];

    return (
      (this.pinned ? this.task(this.pinned) : undefined) ??
      tasks.find((task) => statusFilter(task) === "attention") ??
      tasks.find((task) => statusFilter(task) === "active")
    );
  }

  task(id: string) {
    return this.tasks.get(id);
  }

  refresh = sharedRequest(async () => {
    const { tasks } = await this.controller.tool<TaskList>("app_list_tasks", {
      conversation_id: this.session,
      read_completed: "all",
    });

    this.tasks = new Map(
      tasks
        .filter((task) => task.conversation_id === this.session)
        .map((task) => [task.id, task]),
    );

    this.redraw();
  });
}
