import type { Controller } from "../../../../panel/app/state/controller.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import type { Task } from "../../../../panel/app/state/types.ts";
import type { TimelineItem } from "../../../../panel/features/tasks/chat/chat-model.ts";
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

/** Long enough for new rows to draw before the view moves to them. */
const SCROLL_DELAY_MS = 120;

/**
 * Follows the open task's Chat: opens it at its new messages or its end, keeps
 * the end in view, and marks the task read once its latest message shows.
 */
export class ChatReader {
  private opened?: Opened;
  /** The page, task and tab on screen, each of which starts at its top. */
  private place = "";
  /** Waits for the next drawing's scroll offset. */
  private measuring?: (offset: number) => void;

  constructor(
    private controller: Controller,
    private host: Host,
    private shown: () => boolean,
  ) {
    controller.subscribe(() => this.update());
  }

  /** The event the "New" divider follows, in the open task. */
  get newFrom() {
    return this.opened?.loaded ? this.opened.newFrom : undefined;
  }

  get atLatest() {
    return this.opened?.atLatest ?? true;
  }

  /** The reader scrolled Chat, and whether its end is in view. */
  scrolled(atLatest: boolean) {
    const { opened } = this;
    if (!opened?.loaded || !this.chatTask()) return;
    if (opened.atLatest === atLatest) return;
    opened.atLatest = atLatest;
    this.controller.taskActions.unread.release(opened.task);
    this.update();
    this.host.redraw();
  }

  /** Reports where the pane's window is, on each drawing. */
  drawn(offset: number) {
    this.measuring?.(offset);
    this.measuring = undefined;
  }

  /** Returns to the latest message, reading it first when Chat is short of it. */
  showLatest() {
    const { opened, controller } = this;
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
    const task = this.chatTask();
    const place = `${state.page}:${state.selected ?? ""}:${state.tab}`;
    const moved = place !== this.place;
    this.place = place;

    if (!task) {
      if (moved) this.scroll("start");
      unread.watch(undefined);
      // Another tab keeps the divider. Leaving the task drops it.
      if (!selectedTask(state)) this.opened = undefined;

      return;
    }

    const opened = this.open(task, state.newMark?.revision);
    const chat = state.chat?.task === task.id ? state.chat : undefined;
    if (!chat) return;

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
      if (newMark.through !== undefined) void this.showNew(opened);
    }

    const reading = opened.atLatest && !chat.newer && this.shown();
    unread.watch(reading ? task.id : undefined);

    if (reading) {
      controller.run(() => unread.readThrough(task, chat.cursor));
    }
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
      void this.showNew(opened);
    } else {
      opened.newFrom = undefined;
      this.scroll("end");
    }
  }

  /** The open task while its Chat is on screen. */
  private chatTask(): Task | undefined {
    const state = this.controller.getSnapshot();

    return state.page === "tasks" && state.tab === "chat" && !state.newTask
      ? selectedTask(state)
      : undefined;
  }

  /**
   * Shows the "New" divider. The engine doesn't say whether the end is in view
   * there, so compare the window's place with its place at the end.
   */
  private async showNew(opened: Opened) {
    opened.atLatest = false;
    const end = await this.offsetAt("end");
    const divider = await this.offsetAt({ key: NEW_MESSAGES_ID });
    if (this.opened !== opened) return;
    opened.atLatest = divider >= end;
    this.update();
    this.host.redraw();
  }

  /** Moves the window and returns its first row. */
  private async offsetAt(target: ScrollTarget) {
    await delay(SCROLL_DELAY_MS);
    await this.host.scrollTo(target);

    return new Promise<number>((resolve) => {
      this.measuring = resolve;
      this.host.redraw();
    });
  }

  private scroll(target: ScrollTarget) {
    void delay(SCROLL_DELAY_MS).then(() => this.host.scrollTo(target));
  }
}

const delay = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
