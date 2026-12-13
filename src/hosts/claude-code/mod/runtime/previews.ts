import type {
  PreviewTask,
  TaskPreviews,
} from "../../../../core/shared/tasks/task-previews.ts";
import type { Controller } from "../../../../panel/app/state/controller.ts";
import {
  olderRevision,
  type UpdateRead,
} from "../../../../panel/app/state/panel-view.ts";
import { rowFilter } from "../../../../panel/features/tasks/list/selectors.ts";
import type { Host } from "./host.ts";

/** One Desktop conversation, independent of pane filters and paging. */
export class Previews {
  private snapshot?: TaskPreviews;
  private revision?: string;
  private detached = false;
  private refreshing?: "reading" | "again";
  pinned?: string;
  summary?: PreviewTask;

  constructor(
    readonly session: string,
    private controller: Pick<Controller, "tool" | "followWhileHidden">,
    private host: Pick<Host, "redraw" | "log">,
  ) {}

  pin(id: string) {
    if (!this.task(id)) return;
    this.pinned = this.pinned === id ? undefined : id;
    this.select();
  }

  task(id: string) {
    return this.snapshot?.tasks.find((task) => task.id === id);
  }

  /** A pin wins over a request for input, then the newest working task. */
  private select() {
    const tasks = this.snapshot?.tasks;
    const pinned = this.pinned && this.task(this.pinned);
    if (!pinned) this.pinned = undefined;

    this.summary =
      pinned ||
      tasks?.find((task) => rowFilter(task.kind) === "attention") ||
      tasks?.find((task) => rowFilter(task.kind) === "active");

    this.host.redraw();
  }

  detach() {
    this.detached = true;
    this.snapshot = undefined;
    this.summary = undefined;
    this.pinned = undefined;
    this.controller.followWhileHidden();
  }

  /** Changes during an immediate read need just one more pass. */
  refresh() {
    if (this.refreshing) {
      this.refreshing = "again";

      return;
    }

    this.refreshing = "reading";

    void this.controller
      .tool("app_wait_for_updates")
      .catch(() => this.host.log("Could not load task previews."))
      .finally(() => {
        const again = this.refreshing === "again";
        this.refreshing = undefined;
        if (again && !this.detached) this.refresh();
      });
  }

  /** An omitted snapshot matches the hash sent with this particular request. */
  request() {
    const previous = this.snapshot;
    const atRequest = this.revision;

    return {
      args: {
        conversation_id: this.session,
        ...(previous && {
          known: { revision: atRequest, hash: previous.hash },
        }),
      },
      receive: ({ revision, previews }: UpdateRead) => {
        if (this.detached) return;
        if (olderRevision(revision, this.revision, atRequest)) return;
        this.revision = revision;
        const next = previews ?? previous;
        if (next?.hash === this.snapshot?.hash) return;
        this.snapshot = next;

        this.controller.followWhileHidden(
          next?.tasks.some((task) => task.busy) ? revision : undefined,
        );

        this.select();
      },
    };
  }
}
