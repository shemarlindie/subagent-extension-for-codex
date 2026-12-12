import type { Controller } from "../../../../panel/app/state/controller.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import type { Task } from "../../../../panel/app/state/types.ts";
import {
  chatEnd,
  type TimelineItem,
} from "../../../../panel/features/tasks/chat/chat-model.ts";
import {
  NEW_MESSAGES_ID,
  newMessagesIndex,
} from "../../../../panel/features/tasks/unread/new-messages.ts";
import type { Host, ScrollTarget } from "./host.ts";

/** What the reader has seen of the open task's Chat. */
type Opened = {
  task: string;
  loaded: boolean;
  /** The newest event read when the task opened, which the divider follows. */
  newFrom?: number;
  markRevision?: number;
  /** The reader is at the latest message, so new ones stay in view. */
  atLatest: boolean;
};

type Covered = {
  task: string;
  tab: string;
  offset: number;
  end: ReturnType<typeof chatEnd>;
};

/** Long enough for new rows to draw before the view moves to them. */
const SCROLL_DELAY_MS = 120;
export const READING_POSITION = "reading-position";

/**
 * Follows the open task's Chat: opens it at its new messages or its end, keeps
 * the end in view, and marks the task read once its latest message shows.
 * Activity opens at its end and follows it the same way.
 */
export class ChatReader {
  private opened?: Opened;
  /** The page, task and tab on screen, each of which starts at its top. */
  private place = "";
  private covered?: Covered;

  /** The pane can scroll to a drawn key, but not directly to a row number. */
  restoreRow?: number;
  /** Activity's latest event is in view. */
  private atLatestEvent = true;
  private timer?: ReturnType<typeof setTimeout>;
  private measuring?: (offset: number) => void;

  constructor(
    private controller: Controller,
    private host: Pick<Host, "scrollTo" | "redraw">,
    private shown: () => boolean,
  ) {
    controller.subscribe(() => this.update());
  }

  /** The event the "New" divider follows, in the open task. */
  get newFrom() {
    return this.opened?.loaded ? this.opened.newFrom : undefined;
  }

  /** Whether the end of the open tab is in view, so new content stays in view. */
  get atLatest() {
    return this.followsEvents()
      ? this.atLatestEvent
      : (this.opened?.atLatest ?? true);
  }

  /**
   * The window moved by some rows, leaving others below it. Rows round, so the
   * end can read as one row away. Only moving down arrives there, which also
   * makes the engine follow the end.
   */
  scrolled({ by, below }: { by: number; below: number }) {
    if (!this.shown() || this.controller.getSnapshot().dialog) return;
    const atLatest = by > 0 ? below <= 1 : this.atLatest && below <= 0;
    if (atLatest === this.atLatest) return;

    if (this.followsEvents()) {
      this.atLatestEvent = atLatest;
      if (atLatest) this.scroll("end");
      this.host.redraw();

      return;
    }

    const { opened } = this;
    if (!opened?.loaded || !this.chatTask()) return;
    opened.atLatest = atLatest;
    if (atLatest) this.scroll("end");
    this.controller.taskActions.unread.release(opened.task);
    this.update();
    this.host.redraw();
  }

  /** Remember what was visible before the list takes over the pane. */
  showList(offset: number) {
    const state = this.controller.getSnapshot();

    if (state.selected) {
      this.covered = {
        task: state.selected,
        tab: state.tab,
        offset,
        end: chatEnd(state),
      };
    }

    this.controller.selection.showList();
  }

  /** Reports where the pane's window is, on each drawing. */
  drawn(offset: number) {
    const measure = this.measuring;
    if (measure) this.timer = undefined;
    this.measuring = undefined;
    measure?.(offset);
  }

  /** Returns to the latest message, reading it first when Chat is short of it. */
  showLatest() {
    const { opened, controller } = this;

    if (this.followsEvents()) {
      this.atLatestEvent = true;
      this.scroll("end");

      return;
    }

    if (opened) opened.atLatest = true;

    if (controller.getSnapshot().chat?.newer) {
      controller.run(() => controller.taskDetails.loadLatestChat());
    }

    this.scroll("end");
    this.update();
  }

  /** Follows the controller's state, and the pane opening or closing. */
  update() {
    const { controller } = this;
    const { unread } = controller.taskActions;
    const state = controller.getSnapshot();

    if (!this.shown() || state.dialog) {
      // Resume an interrupted opening or divider measurement on return.
      if (this.timer !== undefined) {
        this.place = "";
        if (this.opened && !this.opened.atLatest) this.opened.loaded = false;
        this.cancelScroll();
      }

      unread.watch(undefined);

      return;
    }

    const place =
      state.page === "tasks" && state.browsing && !state.newTask
        ? "list"
        : `${state.page}:${state.selected ?? ""}:${state.tab}`;

    const moved = place !== this.place;

    if (moved) {
      this.cancelScroll();
      this.restoreRow = undefined;
    }

    this.place = place;

    const covered = this.covered;

    if (covered && (!state.browsing || covered.task !== state.selected)) {
      this.covered = undefined;

      if (
        state.page === "tasks" &&
        covered.task === state.selected &&
        covered.tab === state.tab
      ) {
        this.restore(covered);

        return;
      }
    }

    const task = this.chatTask();

    if (!task) {
      if (moved) this.startPage();
      unread.watch(undefined);
      // Another tab keeps the divider. Leaving the task drops it.
      if (!selectedTask(state)) this.opened = undefined;

      return;
    }

    this.followChat(task, moved);
  }

  private restore(covered: Covered) {
    const task = this.chatTask();

    if (task) {
      const end = chatEnd(this.controller.getSnapshot());

      const unchanged =
        end.id === covered.end.id && end.text === covered.end.text;

      if (!this.opened?.loaded || (this.opened.atLatest && unchanged)) {
        this.followChat(task, true);

        return;
      }

      this.opened.atLatest = false;
    } else if (this.followsEvents() && this.atLatestEvent) {
      this.startPage();

      return;
    }

    this.restoreRow = covered.offset;

    this.scroll({ key: READING_POSITION }, () => {
      this.restoreRow = undefined;
    });
  }

  private followChat(task: Task, moved: boolean) {
    const { controller } = this;
    const { unread } = controller.taskActions;
    const state = controller.getSnapshot();
    const opened = this.open(task, state.newMark?.revision);
    const chat = state.chat?.task === task.id ? state.chat : undefined;

    if (!chat) {
      unread.watch(undefined);

      return;
    }

    if (!opened.loaded) {
      this.arrive(opened, chat.items);
    } else if (moved) {
      // Another tab moved the window, so return to where reading goes on.
      opened.atLatest = true;
      this.scroll("end");
    }

    const { newMark } = state;

    if (newMark?.task === task.id && newMark.revision !== opened.markRevision) {
      opened.markRevision = newMark.revision;
      opened.newFrom = newMark.through;
      if (newMark.through !== undefined) this.showNew(opened);
    }

    const reading = opened.atLatest && !chat.newer;
    unread.watch(reading ? task.id : undefined);

    if (reading) {
      controller.run(() => unread.readThrough(task, chat.cursor));
    }
  }

  /** Shows a page from its top, or Activity from its end. */
  private startPage() {
    const events = this.followsEvents();
    if (events) this.atLatestEvent = true;
    this.scroll(events ? "end" : "start");
  }

  /** Starts reading a task, or goes on with the one already open. */
  private open(task: Task, markRevision: number | undefined) {
    if (this.opened?.task === task.id) return this.opened;

    if (this.opened) {
      this.controller.taskActions.unread.release(this.opened.task);
    }

    this.opened = {
      task: task.id,
      loaded: false,
      newFrom: task.unread ? task.read_through : undefined,
      markRevision,
      atLatest: true,
    };

    return this.opened;
  }

  /** Opens a task's read messages at its new ones, or at the end without any. */
  private arrive(opened: Opened, items: TimelineItem[]) {
    opened.loaded = true;

    if (
      opened.newFrom !== undefined &&
      newMessagesIndex(items, opened.newFrom) !== undefined
    ) {
      this.showNew(opened);
    } else {
      opened.newFrom = undefined;
      this.scroll("end");
    }
  }

  /** Whether the latest activity of a task is on screen. */
  private followsEvents() {
    const state = this.controller.getSnapshot();

    return (
      state.page === "tasks" &&
      !state.browsing &&
      state.tab === "activity" &&
      !state.newTask &&
      Boolean(selectedTask(state))
    );
  }

  /** The open task while its Chat is on screen. */
  private chatTask(): Task | undefined {
    const state = this.controller.getSnapshot();

    return state.page === "tasks" &&
      !state.browsing &&
      state.tab === "chat" &&
      !state.newTask
      ? selectedTask(state)
      : undefined;
  }

  /**
   * Shows the "New" divider. The engine doesn't say whether the end is in view
   * there, so compare the window's place with its place at the end.
   */
  private showNew(opened: Opened) {
    opened.atLatest = false;

    this.scroll("end", (end) => {
      this.scroll({ key: NEW_MESSAGES_ID }, (divider) => {
        opened.atLatest = divider >= end;
        this.update();
        this.host.redraw();
      });
    });
  }

  private cancelScroll() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.measuring = undefined;
  }

  /** Only the latest scroll may measure the next drawing. */
  private scroll(target: ScrollTarget, measure?: (offset: number) => void) {
    this.cancelScroll();

    const timer = setTimeout(() => {
      this.controller.run(async () => {
        try {
          await this.host.scrollTo(
            target,
            typeof target === "object" && target.key === READING_POSITION
              ? "start"
              : undefined,
          );

          if (timer !== this.timer || !measure) return;
          this.measuring = measure;
          this.host.redraw();
        } finally {
          if (timer === this.timer && !this.measuring) this.timer = undefined;
        }
      });
    }, SCROLL_DELAY_MS);

    this.timer = timer;
  }
}
