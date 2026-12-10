import type { TurnActivityPage } from "../../../core/shared/tasks/activity/activity-tail.ts";
import type { PanelView, ViewRequest } from "../../app/state/panel-view.ts";
import type { Snapshot } from "../../app/state/types.ts";
import {
  activityCursor,
  mergeActivity,
  turnStart,
} from "./activity/event-history.ts";
import { mergeChat } from "./chat/chat-state.ts";
import type { DraftFollower } from "./chat/drafts/draft-follower.ts";
import type { TimingReporter } from "./controls/timing-reporter.ts";

interface TaskDetailContext {
  timing: Pick<TimingReporter, "observe" | "merge">;
  snapshot(): Snapshot;
  closed(): boolean;
  /** The controller advances this whenever selection or scope changes. */
  generation(): number;
  patch(patch: Partial<Snapshot>): void;
  tool<T>(name: string, args: Record<string, unknown>): Promise<T>;
  setTab(tab: Snapshot["tab"]): void;
  drafts: Pick<DraftFollower, "show">;
  refresh(): Promise<void>;
}

/**
 * The Chat items the panel holds for `task`, as a view names them: its first
 * while earlier ones remain and its last while newer ones remain, or none
 * while it reads the latest page afresh.
 */
function chatBounds(
  state: Snapshot,
  task: string,
): { from?: string; to?: string; latest?: true } {
  const chat = state.chat?.task === task ? state.chat : undefined;
  if (chat?.loadingLatest) return { latest: true };
  const from = chat?.older ? chat.items[0]?.id : undefined;
  const to = chat?.newer ? chat.items.at(-1)?.id : undefined;

  return {
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to }),
  };
}

/** The view's Chat and Activity arguments for the selected task. */
export function detailReads(state: Snapshot) {
  const id = state.selected;
  if (!id) return {};
  const chat = state.chat?.task === id ? state.chat : undefined;
  const bounds = chatBounds(state, id);

  return {
    chat: {
      task_id: id,
      ...bounds,
      ...(bounds.latest
        ? { after: 0 }
        : {
            after: chat?.cursor ?? 0,
            ...(chat?.loadingOlder && { older: true as const }),
            ...(chat?.loadingNewer && { newer: true as const }),
          }),
    },
    activity: {
      task_id: id,
      after: activityCursor(state.events, id, state.activityCursor),
    },
  };
}

/**
 * Merges the selected task's Chat and Activity without replacing newer
 * views, and reads turn history.
 */
export class TaskDetailLoader {
  constructor(private context: TaskDetailContext) {}

  /**
   * Merges the Chat and Activity a view read for its request's selection.
   * Returns false when the selection has changed since, so the read is
   * stale and the selected task's details are still to read.
   */
  merge(
    { args, selection, draftRead }: ViewRequest,
    { chat, activity }: PanelView,
  ) {
    const current = this.context.snapshot();
    const id = current.selected;

    if (!id || this.context.closed()) return true;

    // A read from before a page loaded would skip updates to that page, or
    // add it twice.
    const bounds = chatBounds(current, id);

    if (
      args.chat?.task_id !== id ||
      args.chat.from !== bounds.from ||
      args.chat.to !== bounds.to ||
      args.chat.latest !== bounds.latest ||
      selection !== this.context.generation()
    ) {
      return false;
    }

    // A read that left out the details found no task to show them for.
    if (!chat || !activity) return true;

    const events = mergeActivity(
      {
        events: current.events,
        dropped: current.droppedEvents,
        cursor: current.activityCursor,
      },
      id,
      activity,
    );

    this.context.patch({
      events: events.events,
      droppedEvents: events.dropped,
      activityCursor: events.cursor,
      loadingTaskHistory: undefined,
      // A read of the latest page replaces the window it was asked from.
      chat: mergeChat(args.chat.latest ? undefined : current.chat, id, chat),
    });

    this.context.drafts.show(draftRead);

    return true;
  }

  /**
   * Reads the page of Chat before its first item with the next view. Views
   * keep asking until one returns it, so a failed read retries with the next.
   */
  loadOlderChat() {
    return this.loadChatPage("older", "loadingOlder");
  }

  /** Reads the page of Chat after its last item, as `loadOlderChat` does. */
  loadNewerChat() {
    return this.loadChatPage("newer", "loadingNewer");
  }

  private async loadChatPage(
    remain: "older" | "newer",
    loading: "loadingOlder" | "loadingNewer",
  ) {
    const { chat, selected } = this.context.snapshot();

    if (
      !chat ||
      chat.task !== selected ||
      !chat[remain] ||
      chat[loading] ||
      chat.loadingLatest
    ) {
      return;
    }

    this.context.patch({ chat: { ...chat, [loading]: true } });
    await this.context.refresh();
  }

  /**
   * While newer Chat remains, reads the latest page afresh with the next
   * view, in place of the items shown. Earlier pages then load as usual.
   */
  async loadLatestChat() {
    const { chat, selected } = this.context.snapshot();

    if (!chat || chat.task !== selected || !chat.newer || chat.loadingLatest) {
      return;
    }

    this.context.patch({ chat: { ...chat, loadingLatest: true } });
    await this.context.refresh();
  }

  /** Reads a turn's own events when the latest activity no longer holds them. */
  async viewTurn(turn: number) {
    const state = this.context.snapshot();
    const task = state.selected;

    if (!task) return;

    const shown =
      turnStart(
        { events: state.events, dropped: state.droppedEvents },
        turn,
      ) !== undefined;

    const focus = {
      task,
      turn,
      request: (state.activityFocus?.request ?? 0) + 1,
      ...(shown ? {} : { range: "loading" as const }),
    };

    this.context.patch({ activityFocus: focus });
    this.context.setTab("activity");
    if (shown) return;

    // Object identity also rejects old reads after returning to latest activity
    // or reselecting the same task, when request numbers can start over.
    const current = () =>
      !this.context.closed() && this.context.snapshot().activityFocus === focus;

    try {
      const page = await this.context.tool<TurnActivityPage>(
        "app_get_turn_activity",
        { task_id: task, turn },
      );

      if (current()) {
        this.context.timing.merge("activity_turn", page.events.length, () => {
          this.context.patch({
            activityFocus: {
              ...focus,
              range: { events: page.events, dropped: page.dropped },
            },
          });
        });
      } else {
        this.context.timing.observe("activity_turn", "merge", 0, {
          stale_count: 1,
        });
      }
    } catch (error) {
      if (current()) this.context.patch({ activityFocus: undefined });
      throw error;
    }
  }

  showLatest() {
    this.context.patch({ activityFocus: undefined });
  }
}
