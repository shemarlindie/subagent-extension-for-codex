import { defaultSelection, selectionPatch } from "./selection.ts";
import type { SessionStateStore } from "./session/session-state.ts";
import type { PersistedViewState, Snapshot, Tab, Task } from "./types.ts";

interface TaskSelectionContext {
  snapshot(): Snapshot;
  patch(patch: Partial<Snapshot>): void;
  run(action: () => Promise<unknown>): void;
  refresh(): Promise<void>;
  /** Shares the selected task with the host's model. */
  share(): Promise<void>;
  /** Drops the view restored from the URL once the user or host chooses a task. */
  forgetRestoredView(): void;
  /** Whether the panel is wide enough to open a task by default. */
  wide(): boolean;
  /** Follows a tab change, such as by reading the new tab's data. */
  tabShown(): void;
  session: SessionStateStore;
}

/** Decides which task and tab the panel shows, and keeps the user's choices from late reads. */
export class TaskSelection {
  /** Moves on every selection change, so reads for an earlier selection never apply. */
  private selectionGeneration = 0;
  /** Whether the user or host chose the selected task. */
  private explicitSelection = false;
  /** Whether the user left the selection, so the list doesn't choose one again. */
  private browsingList: boolean;
  /** Protects user task and tab choices from late task-list results. */
  private tabIntentRevision = 0;
  private tabIntentRevisionAtSelection = 0;
  /** Whether a task-list read changed the selection the host last saw. */
  private reconcileShare = false;

  constructor(
    private context: TaskSelectionContext,
    browsing: boolean,
  ) {
    this.browsingList = browsing;
  }

  get generation() {
    return this.selectionGeneration;
  }

  get explicit() {
    return this.explicitSelection;
  }

  get browsing() {
    return this.browsingList;
  }

  /** The tab intent revision, which view requests carry to keep a user's tab. */
  get tabIntent() {
    return this.tabIntentRevision;
  }

  private state() {
    return this.context.snapshot();
  }

  async select(id: string) {
    this.context.patch(this.chooseTask(id));

    await this.context.refresh();
    await this.context.share();
  }

  /** Records a task the user or panel chose, returning the patch that shows it on its last tab. */
  chooseTask(id: string) {
    this.choose();
    this.context.forgetRestoredView();

    return selectionPatch(id, this.tabOf(id));
  }

  back() {
    const state = this.state();
    const previousTask = state.selected ?? state.previousTask;

    this.leave(true);
    this.context.patch({ previousTask });
  }

  setTab(tab: Tab) {
    if (tab !== this.state().tab) this.tabIntentRevision++;
    this.context.patch({ tab });
    this.context.tabShown();
  }

  /** Clears the selection. `browsing` keeps the list from choosing one again. */
  leave(browsing: boolean) {
    this.explicitSelection = false;
    this.browsingList = browsing;
    ++this.selectionGeneration;
    this.tabIntentRevision++;

    this.context.patch({ ...selectionPatch(undefined), newTask: undefined });
    this.context.run(() => this.context.share());
  }

  /** Makes reads for the current selection obsolete, such as when the panel closes. */
  invalidate() {
    ++this.selectionGeneration;
  }

  /**
   * Forgets the selection's flags when the scope changes. A narrow panel still
   * browsing its list stays there, since opening a task would hide it. `share`
   * shares the selection once the next task-list read settles it.
   */
  reset(share = false) {
    this.invalidate();
    this.explicitSelection = false;
    if (this.context.wide()) this.browsingList = false;
    if (share) this.reconcileShare = true;
  }

  /** Shares a selection a task-list read changed, so the host sees the same task as the panel. */
  async shareIfDue() {
    if (!this.reconcileShare) return;
    await this.context.share();
    this.reconcileShare = false;
  }

  /**
   * The selection and tab after a task-list read: a URL-restored task or
   * browsing state first, then the current task while the list still has it,
   * then the default task. A tab the user changed since this selection or read
   * began is kept.
   */
  reconcile(
    tasks: Task[],
    tabIntentRevisionAtReadStart: number,
    restored: PersistedViewState | undefined,
  ) {
    let selected = this.state().selected;

    const preserveCurrentTab =
      this.tabIntentRevision !== this.tabIntentRevisionAtSelection ||
      this.tabIntentRevision !== tabIntentRevisionAtReadStart;

    if (selected && !tasks.some((task) => task.id === selected)) {
      selected = undefined;
      this.reconcileShare = true;
      this.explicitSelection = false;
      this.selectionGeneration++;

      this.context.patch({
        events: [],
        activityFocus: undefined,
        chat: undefined,
        draft: undefined,
      });
    }

    let tab = this.state().tab;

    const restoredTask = restored?.selected
      ? tasks.find((task) => task.id === restored.selected)
      : undefined;

    if (restoredTask) {
      selected = restoredTask.id;
      this.explicitSelection = true;
      this.browsingList = false;

      if (!preserveCurrentTab) {
        tab = restored?.tab ?? this.tabOf(selected);
      }
    } else if (restored?.browsing) {
      selected = undefined;
      this.explicitSelection = false;
      this.browsingList = true;
    }

    if (!selected) {
      selected = this.defaultSelection(tasks);

      if (selected && !preserveCurrentTab) {
        tab = this.tabOf(selected);
      }
    }

    return { selected, tab };
  }

  /** Keeps a selection the list still contains; otherwise falls back to the default task. */
  fallback(tasks: Task[]): Partial<Snapshot> {
    const current = this.state().selected;
    if (current && tasks.some((task) => task.id === current)) return {};

    if (current) {
      this.reconcileShare = true;
      this.explicitSelection = false;
      this.selectionGeneration++;
    }

    const selected = this.defaultSelection(tasks);
    if (!current && !selected) return {};

    return {
      selected,
      ...(selected ? { tab: this.tabOf(selected) } : {}),
      loadingTaskHistory: selected,
    };
  }

  /**
   * Records a task a host link chose, returning the patch that shows it. Host
   * links respect a tab the user chose after selecting this task.
   */
  chooseFromHost(taskId: string, requestedTab?: string) {
    const state = this.state();

    const preserveCurrentTab =
      taskId === state.selected &&
      this.tabIntentRevision !== this.tabIntentRevisionAtSelection;

    let tab: Tab;

    if (preserveCurrentTab) {
      tab = state.tab;
    } else if (
      requestedTab === "chat" ||
      requestedTab === "changes" ||
      requestedTab === "activity" ||
      requestedTab === "details"
    ) {
      tab = requestedTab;
    } else {
      tab = this.tabOf(taskId);
    }

    this.choose(!preserveCurrentTab);

    return { ...selectionPatch(taskId), tab };
  }

  /**
   * Records a task the user or host chose, so late task-list reads keep it.
   * `newTabIntent` also starts tab tracking afresh for this selection.
   */
  private choose(newTabIntent = true) {
    ++this.selectionGeneration;
    this.explicitSelection = true;
    this.browsingList = false;
    this.tabIntentRevision++;

    if (newTabIntent) {
      this.tabIntentRevisionAtSelection = this.tabIntentRevision;
    }
  }

  private tabOf(id: string) {
    return this.context.session.get("task", id).tab;
  }

  private defaultSelection(tasks: Task[]) {
    return defaultSelection(
      tasks,
      this.state(),
      this.browsingList,
      this.context.wide(),
    );
  }
}
