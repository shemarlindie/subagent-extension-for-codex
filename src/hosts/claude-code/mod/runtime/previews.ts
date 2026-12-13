import { projectKey } from "../../../../core/shared/projects/project-key.ts";
import { busyStatuses } from "../../../../core/shared/tasks/model.ts";
import type { Controller } from "../../../../panel/app/state/controller.ts";
import type {
  Snapshot,
  Task,
  TaskList,
} from "../../../../panel/app/state/types.ts";
import { statusFilter } from "../../../../panel/features/tasks/list/selectors.ts";
import { sharedRequest } from "../../../../panel/shared/utils/shared-request.ts";
import type { Host } from "./host.ts";

/** One conversation's task summaries, independent of pane filters and paging. */
export class Previews {
  private tasks = new Map<string, Task>();
  private detached = false;
  private version = 0;
  pinned?: string;
  summary?: Task;

  constructor(
    readonly session: string,
    private controller: Pick<Controller, "tool" | "followWhileHidden">,
    private host: Pick<Host, "redraw" | "log">,
  ) {}

  pin(id: string) {
    if (!this.tasks.has(id)) return;
    this.pinned = this.pinned === id ? undefined : id;
    this.select();
    this.host.redraw();
  }

  task(id: string) {
    return this.tasks.get(id);
  }

  /** A pin wins over a request for input, then the newest working task. */
  private select() {
    const tasks = [...this.tasks.values()];

    this.summary =
      (this.pinned ? this.task(this.pinned) : undefined) ??
      tasks.find((task) => statusFilter(task) === "attention") ??
      tasks.find((task) => statusFilter(task) === "active");
  }

  detach() {
    this.detached = true;
    this.version++;
    this.tasks.clear();
    this.summary = undefined;
    this.pinned = undefined;
    this.controller.followWhileHidden();
  }

  /** Reuse pane rows without treating paging or a scope change as deletion. */
  fromPane(state: Snapshot, previous: Snapshot) {
    if (state.taskListLoading || !state.scopeKnown) return;

    const rows = this.rows(state.tasks);

    // Confirm removals before changing a pin or picking an older task.
    if (previous.tasks.some(({ id }) => this.tasks.has(id) && !rows.has(id))) {
      return this.refresh();
    }

    for (const task of this.tasks.values()) {
      if (rows.has(task.id)) continue;
      // A task can also disappear from an unloaded page.
      const key = projectKey(task);

      if (
        busyStatuses.includes(task.status) ||
        (previous.readCompleted?.[key] ?? 0) > (state.readCompleted?.[key] ?? 0)
      ) {
        return this.refresh();
      }

      rows.set(task.id, task);
    }

    this.version++;
    this.apply(rows);
  }

  private rows(tasks: Task[]) {
    return new Map(
      tasks
        .filter(
          (task) => task.conversation_id === this.session && !task.archived_at,
        )
        .map((task) => [task.id, task]),
    );
  }

  private apply(rows: Map<string, Task>) {
    this.tasks = rows;
    if (this.pinned && !rows.has(this.pinned)) this.pinned = undefined;
    this.select();

    this.controller.followWhileHidden(
      [...rows.values()].some((task) => busyStatuses.includes(task.status))
        ? this.read
        : undefined,
    );
  }

  refresh() {
    void this.read().catch(() =>
      this.host.log("Could not load task previews."),
    );
  }

  /** A change during a list read needs one more pass, even if several arrive. */
  private read = () => {
    this.version++;

    return this.load();
  };

  private load = sharedRequest(async () => {
    while (!this.detached) {
      const version = this.version;

      const { tasks } = await this.controller.tool<TaskList>("app_list_tasks", {
        conversation_id: this.session,
        read_completed: "all",
      });

      // A newer pane update, local change or detach supersedes this read.
      if (version !== this.version) continue;
      this.apply(this.rows(tasks));
      this.host.redraw();

      return;
    }
  });
}
