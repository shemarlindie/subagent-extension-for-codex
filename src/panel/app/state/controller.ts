import type { MessageAttachment } from "../../../core/shared/attachments/model.ts";
import { panelLoadOperation } from "../../../core/shared/tasks/panel-timing.ts";
import { loadedFiles } from "../../features/attachments/loaded-files.ts";
import { ChangeLoader } from "../../features/changes/change-loader.ts";
import { delegateReadsReady } from "../../features/delegation/delegate-reads.ts";
import {
  NewTaskLoader,
  rescopedNewTask,
} from "../../features/delegation/new-task/new-task-loader.ts";
import { newTaskSessionId } from "../../features/delegation/new-task/new-task-values.ts";
import { ProjectWorkerReads } from "../../features/delegation/project-worker-reads.ts";
import { ProjectActions } from "../../features/projects/project-actions.ts";
import { workersStale } from "../../features/providers/worker-freshness.ts";
import { PanelSettingsActions } from "../../features/settings/panel-settings-actions.ts";
import { DraftFollower } from "../../features/tasks/chat/drafts/draft-follower.ts";
import {
  handoffMessage,
  type HandoffTarget,
} from "../../features/tasks/controls/handoff-message.ts";
import { TaskActions } from "../../features/tasks/controls/task-actions.ts";
import { TimingReporter } from "../../features/tasks/controls/timing-reporter.ts";
import { PendingUpdateTracker } from "../../features/tasks/pending-updates/pending-update-tracker.ts";
import { TaskDetailLoader } from "../../features/tasks/task-detail-loader.ts";
import { errorMessage } from "../../shared/utils/error-message.ts";
import { sharedRequest } from "../../shared/utils/shared-request.ts";
import {
  canNavigate,
  DEFAULT_PAGE,
  isSettingsPageDialog,
  PAGES,
  type PageId,
} from "../navigation/pages.ts";
import { CONNECTION, type ConnectionLabel } from "./connection.ts";
import { initialState } from "./initial-state.ts";
import {
  browserEnvironment,
  type PanelEnvironment,
} from "./panel-environment.ts";
import {
  viewArgs,
  viewSettings,
  type UpdateRead,
  type ViewRead,
  type ViewRequest,
} from "./panel-view.ts";
import { patchState } from "./patch-state.ts";
import {
  PersistedDialogs,
  type DialogDrafts,
} from "./persistence/persisted-dialogs.ts";
import { persistView } from "./persistence/persisted-view.ts";
import { ReadCompletedPaging } from "./read-completed-paging.ts";
import { RevisionTrigger } from "./revision-trigger.ts";
import {
  parsePanelScope,
  projectRemovalReset,
  tasksInScope,
} from "./scope-reconciliation.ts";
import { selectionPatch } from "./selection.ts";
import { availableFilter, findTask } from "./selectors.ts";
import { SessionStateStore } from "./session/session-state.ts";
import { TaskArrivals, taskArrivalTarget } from "./task-arrivals.ts";
import {
  lacksNewSelection,
  otherPages,
  unloadedCounts,
} from "./task-list-read.ts";
import { TaskSelection } from "./task-selection.ts";
import type {
  DialogState,
  Filter,
  OpenDialogRequest,
  PanelData,
  PersistedDialogDraft,
  PersistedViewState,
  Project,
  Snapshot,
  Task,
  TaskList,
  Transport,
  UiStatePersistence,
  Worker,
} from "./types.ts";
import { UndoHistory } from "./undo-history.ts";
import { UpdateFollower, type PreviewFeed } from "./update-follower.ts";
import {
  ViewRefresh,
  type ApplyResult,
  type RefreshOutcome,
} from "./view-refresh.ts";

function formReadsReady(dialog: DialogState) {
  if (dialog.kind === "settings") return dialog.status === "ready";

  return dialog.kind !== "delegate" || delegateReadsReady(dialog);
}

/** How long a quiet panel waits before refreshing for writes the service can't announce. */
const FALLBACK_REFRESH_MS = 30_000;

/** Ends the first-read placeholders when the panel can't read tasks. */
const READS_STOPPED = {
  taskListLoading: false,
  loadingTaskHistory: undefined,
} satisfies Partial<Snapshot>;

/** Owns async lifecycles and reviewed scope; components own presentation and drafts. */
export class Controller {
  private state: Snapshot;
  private stateContext = {
    snapshot: () => this.state,
    recordHistory: () => this.environment.undo !== false,
    refresh: () => this.refresh(),
    closed: () => this.disposed,
    hidden: () => this.environment.hidden(),
    patch: (patch: Partial<Snapshot>) => this.patch(patch),
    tool: <T>(...args: Parameters<Transport["tool"]>) => this.tool<T>(...args),
  };

  readonly timing: TimingReporter = new TimingReporter(this.stateContext);
  readonly panelSettings = new PanelSettingsActions(this.stateContext);

  private draftFollower = new DraftFollower({
    ...this.stateContext,
    streamsDrafts: () => this.transport.watch !== undefined,
    run: (action) => this.run(action),
    retarget: () => this.updates.retarget(),
  });

  readonly taskDetails = new TaskDetailLoader({
    ...this.stateContext,
    generation: () => this.selection.generation,
    setTab: (tab) => this.selection.setTab(tab),
    drafts: this.draftFollower,
    timing: this.timing,
  });

  readonly readCompletedPaging = new ReadCompletedPaging({
    ...this.stateContext,
    refresh: () => this.run(() => this.refresh()),
  });

  private revisions = new RevisionTrigger({
    ...this.stateContext,
    busy: () => this.state.busy,
    refresh: () => this.run(() => this.refresh()),
  });

  private updates = new UpdateFollower({
    ...this.stateContext,
    status: (text) => this.showConnection(text),
    manualReconnect: () => !!this.transport.manualReconnect,
    needsScope: () => !this.state.scopeKnown,
    viewRequest: () =>
      this.state.scopeKnown && !this.state.busy
        ? this.viewRequest()
        : undefined,
    receive: (read, request) => this.receive(read, request),
    draftTarget: () => this.draftFollower.target(),
    receiveDraft: (target, read) => this.draftFollower.receive(target, read),
  });

  private stopVisibility?: () => void;
  /** Whether the transport has reported its connection status. */
  private transportStatus = false;

  private listeners = new Set<() => void>();
  readonly session: SessionStateStore;
  /** Which task and tab the panel shows. */
  readonly selection: TaskSelection;
  private disposed = false;
  private started = false;
  private projectGeneration = 0;
  private arrivals = new TaskArrivals();
  private restoredView?: PersistedViewState;
  private persistedDialogs: PersistedDialogs;
  /** Dialog drafts and the last settings section, for forms. */
  readonly dialogs: DialogDrafts;
  private viewStateReady = false;
  private timer?: ReturnType<typeof setTimeout>;
  /** When workers were last read, so a CLI that breaks mid-session still shows. */
  private workersReadAt = 0;
  private readProjects = sharedRequest(() =>
    this.tool<Project[]>("list_projects"),
  );

  private readWorkers = sharedRequest(() =>
    this.tool<Worker[]>("list_workers", { catalog: "omit" }),
  );

  readonly projectWorkerReads = new ProjectWorkerReads(this.stateContext);

  /** Shared reads for the new-task composer and Advanced task dialog. */
  private formContext = {
    ...this.stateContext,
    readProjects: () => this.readProjects(),
    readWorkers: async () => {
      const workers = await this.readWorkers();
      this.workersReadAt = Date.now();

      return workers;
    },
    refresh: () => this.run(() => this.refresh()),
  };

  readonly newTasks = new NewTaskLoader({
    ...this.formContext,
    seedDraft: (dialog, draft) =>
      this.persistedDialogs.seed(dialog, draft, false),
    explicitSelection: () => this.selection.explicit,
    addChatProjectForTask: (repository) =>
      this.projects.addChatProjectForTask(repository),
    session: () => this.session,
    loadedFiles: (form, id) => loadedFiles(this.session, form, id),
    leaveSelection: () => this.selection.leave(false),
    // Shows the started task on its Chat tab.
    created: async (task, arrival, sentDraft) => {
      this.session.update("task", task.id, arrival);
      this.selectStarted(task, sentDraft);
      await this.refresh().catch(this.report);
      await this.share().catch(this.report);
    },
  });

  /** The user's reversible changes, for undo and redo. */
  readonly undo = new UndoHistory(this.stateContext);

  readonly projects = new ProjectActions({
    ...this.stateContext,
    run: (action) => this.run(action),
    report: (error) => this.report(error),
    projectWrite: () => ++this.projectGeneration,
    clearProjectScope: () => this.clearProjectScope(),
    closeDialog: () => this.closeDialog(),
    submit: (operation) => this.submit(operation),
    changeProject: (repository) => this.changeProject(repository),
    projectAdded: (repository) => this.newTasks.projectAdded(repository),
    undo: this.undo,
  });

  readonly taskActions = new TaskActions({
    timing: this.timing,
    ...this.stateContext,
    open: (dialog) => this.open(dialog),
    report: (error) => this.report(error),
    forgetQuestion: (requestId) => this.session.remove("question", requestId),
    leaveSelection: () => this.selection.leave(true),
    select: (id) => this.selection.select(id),
    undo: this.undo,
  });

  readonly changes = new ChangeLoader({
    ...this.stateContext,
    open: (dialog) => this.open(dialog),
  });

  readonly pendingUpdates = new PendingUpdateTracker(this.stateContext);

  private views = new ViewRefresh({
    timing: this.timing,
    tool: (name, args) => this.tool(name, args),
    connected: () => !this.disposed && this.state.connected,
    scope: () => this.state.scopeVersion,
    stale: (version) => this.stale(version),
    ensureScope: () => this.ensureScope(),
    request: () => this.viewRequest(),
    apply: (read) => this.applyView(read),
    settled: (outcome) => this.settled(outcome),
  });

  constructor(
    readonly transport: Transport,
    private environment: PanelEnvironment = browserEnvironment,
    private viewState?: UiStatePersistence,
  ) {
    this.session = new SessionStateStore(viewState?.composerDrafts);
    this.restoredView = viewState?.initial.view ?? {};
    const browsing = this.restoredView.browsing === true;

    this.selection = new TaskSelection({
      ...this.stateContext,
      run: (action) => this.run(action),
      share: () => this.share(),
      forgetRestoredView: () => (this.restoredView = undefined),
      wide: () => this.environment.wide(),
      tabShown: () => {
        this.draftFollower.show();
        this.run(() => this.changes.loadChangesIfStale());
      },
      session: this.session,
    });

    this.dialogs = this.persistedDialogs = new PersistedDialogs(
      {
        ...this.stateContext,
        changed: () => {
          if (this.viewStateReady) this.saveViewState();
        },
        save: () => this.saveViewState(),
        show: (dialog) => this.patch({ dialog, formError: "" }),
        openSettings: () => this.reopenSettings(),
        openDelegate: (...args) => this.newTasks.openDelegate(...args),
      },
      viewState?.initial,
    );

    const initial = initialState();

    const restoredSelection = browsing ? undefined : this.restoredView.selected;

    // Seed URL-backed controls before the first render, then validate task data on load.
    this.state = {
      ...initial,
      page: this.restoredView.page ?? initial.page,
      filter: this.restoredView.filter ?? initial.filter,
      search: this.restoredView.search ?? initial.search,
      readCompletedPages: {
        search: this.restoredView.search ?? initial.search,
      },
      tab: this.restoredView.tab ?? initial.tab,
      selected: restoredSelection,
      browsing,
      loadingTaskHistory: restoredSelection,
    };

    // A real host's saved Settings page waits until the panel knows its chat.
    if (this.persistedDialogs.reopenable()?.kind === "settings") {
      this.state = { ...this.state, page: "settings" };
    }
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  };

  private patch(patch: Partial<Snapshot>) {
    if (this.disposed) return;

    if (patch.dialog && patch.dialog !== this.state.dialog) {
      this.persistedDialogs.shown(this.state.dialog, patch.dialog);
    }

    const previous = this.state;
    this.state = patchState(previous, patch);
    // Every notification reruns each subscriber's selector.
    if (this.state === previous) return;

    if (this.state.selected) {
      this.session.update("task", this.state.selected, { tab: this.state.tab });
    }

    this.listeners.forEach((listener) => listener());
    if (this.viewStateReady) this.saveViewState();
    if (previous.busy && !this.state.busy) this.revisions.resume();
  }

  private saveViewState() {
    this.viewState?.save({
      view: persistView(this.state),
      ...this.persistedDialogs.saved(),
    });
  }

  /** Reopens a saved Settings page, which waits for a real host's chat. */
  private reopenSettings() {
    if (this.state.page !== "settings") this.patch({ page: "settings" });
    void this.panelSettings.open();
  }

  private closeDialog() {
    this.persistedDialogs.pop();
    this.patch({ dialog: undefined, formError: "" });
    this.persistedDialogs.restore(this.state.tasks, this.state.scopeVersion);
  }

  report = (error: unknown) => {
    if (!this.disposed) this.patch({ error: errorMessage(error) });
  };

  reportActionFailure = (message: string) => {
    if (!this.disposed) this.patch({ actionFailure: message });
  };

  dismissActionFailure = () => this.patch({ actionFailure: undefined });

  run = (action: () => Promise<unknown>) => {
    void action().catch(this.report);
  };

  /** Adapts an async event handler, such as a form submit, through `run`. */
  handle =
    <Args extends unknown[]>(action: (...args: Args) => Promise<unknown>) =>
    (...args: Args) =>
      this.run(() => action(...args));

  /** Shows the transport's connection status, which refreshes then leave alone. */
  private showConnection(connection: ConnectionLabel) {
    this.transportStatus = true;
    if (connection !== this.state.connection) this.patch({ connection });
  }

  showHostRequired() {
    this.patch({ connection: CONNECTION.hostRequired, ...READS_STOPPED });
  }

  async start() {
    if (this.started || this.disposed) return;
    this.started = true;

    try {
      await this.transport.connect({
        scope: (data) => this.applyScope(data),
        status: (connection) => this.showConnection(connection),
        login: () => this.patch({ loginRequired: true, ...READS_STOPPED }),
        host: (host) => this.patch({ host }),
        teardown: () => this.dispose(),
        timing: (...args) => this.timing.observe(...args),
        draft: (update) => this.draftFollower.apply(update),
        revision: (value) => this.revisions.report(value),
      });

      if (this.isDisposed()) return;

      this.stopVisibility = this.environment.onVisibilityChange?.(() => {
        // A hidden panel stops reading, and other panels may have shown the
        // tasks created meanwhile, so it announces none of them.
        if (this.environment.hidden()) return;
        this.arrivals.reset();
        if (this.updates.resume()) this.revisions.clearPending();
        else this.revisions.resume();
      });

      this.patch({ connected: true, loginRequired: false });
      const savedDialog = this.persistedDialogs.reopenable();

      if (!this.state.dialog && savedDialog?.kind === "settings") {
        this.reopenSettings();
      } else if (!this.state.dialog && savedDialog?.kind === "delegate") {
        this.newTasks.openDelegate(
          savedDialog.repository,
          savedDialog.revision,
        );
      }

      await this.refresh();
      if (this.isDisposed()) return;
      this.transport.watch?.();
    } catch (error) {
      if (!this.state.connected) {
        this.patch({ connection: CONNECTION.failed, ...READS_STOPPED });
      }

      this.report(error);
    }

    // A transient first read can recover through the event stream's fallback or a held wait.
    if (this.isDisposed() || !this.state.connected) return;
    if (this.transport.watch) this.schedule();
    else this.updates.follow(this.views.revision);
  }

  /**
   * Refreshes after a quiet spell, for writes the service doesn't announce,
   * such as the projects CLI's. Each completed refresh restarts the wait.
   * Without streamed changes, each update wait that runs out returns a view
   * instead.
   */
  private schedule() {
    clearTimeout(this.timer);
    if (this.disposed || !this.transport.watch) return;

    this.timer = setTimeout(
      () => this.run(() => this.fallbackRefresh()),
      FALLBACK_REFRESH_MS,
    );
  }

  private async fallbackRefresh() {
    try {
      if (!this.environment.hidden() && !this.state.busy) {
        await this.refresh();
      }
    } finally {
      if (!this.disposed) this.schedule();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.selection.invalidate();
    clearTimeout(this.timer);
    this.readCompletedPaging.dispose();
    this.revisions.dispose();
    this.stopVisibility?.();
    this.timing.dispose();
    this.transport.dispose();
    this.listeners.clear();
  }

  // Calls rather than field reads: an await can dispose the controller or
  // replace its state, but TypeScript keeps a field's narrowing across it.
  private isDisposed() {
    return this.disposed;
  }

  /** Whether disposal or a scope change made an in-flight read obsolete. */
  private stale(version: number) {
    return this.disposed || version !== this.state.scopeVersion;
  }

  async login(token: string) {
    await this.transport.login?.(token);

    this.patch({
      loginRequired: false,
      error: "",
      taskListLoading: true,
      loadingTaskHistory: this.state.selected,
    });

    await this.refresh();
    this.transport.watch?.();
  }

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ) {
    if (this.disposed) throw new Error("The console has closed.");

    return this.timing.fetch(panelLoadOperation(name), () =>
      this.transport.tool<T>(name, args, signal),
    );
  }

  followPreviews = (feed?: PreviewFeed) => this.updates.followPreviews(feed);

  reconnect = () => this.updates.restart();

  /** Reads and applies the panel's view at once. */
  refresh = () => this.views.load();

  /**
   * Applies a view a held update wait returned. One the panel can't apply
   * now, or a wait that returned none, leaves a refresh due instead.
   */
  private async receive({ revision, view }: UpdateRead, request?: ViewRequest) {
    // A preview wait can finish on either side of the first view read.
    if (!request && (this.views.starting || this.views.revision === revision)) {
      return;
    }

    if (!view || !request || this.state.busy) return this.revisions.due();
    await this.views.load({ revision, view, request }).catch(this.report);
  }

  /** The view arguments for the panel now, with the counters that guard them. */
  private viewRequest(): ViewRequest {
    return {
      args: viewArgs(this.state, this.restoredView?.selected),
      draftRead: this.draftFollower.reading(),
      scope: this.state.scopeVersion,
      projects: this.projectGeneration,
      selection: this.selection.generation,
      tab: this.selection.tabIntent,
    };
  }

  /** Reads the panel scope when it isn't known yet; false when the scope changed meanwhile. */
  private async ensureScope() {
    if (this.state.scopeKnown) return true;
    const version = this.state.scopeVersion;
    const conversation = await this.transport.initialConversation?.();
    if (this.stale(version)) return false;

    const context = await this.tool<PanelData>("get_panel_context", {
      conversation_id: conversation ?? null,
    });

    if (this.stale(version)) return false;

    if (!this.applyScope(context, false)) {
      throw new Error("The service returned no panel scope.");
    }

    return true;
  }

  /** Shows how a load ended, then restarts the fallback wait. */
  private settled(outcome: RefreshOutcome) {
    if (outcome === "applied") {
      this.patch({
        ...(this.transportStatus ? {} : { connection: CONNECTION.connected }),
        error: "",
      });
    } else if (outcome !== "stale") {
      this.contextRead("error", outcome.error);

      if (!this.transportStatus) {
        this.patch({ connection: CONNECTION.reconnecting });
      }
    }

    if (this.started) this.schedule();
  }

  /**
   * Applies each part of a view that still fits the panel. Parts still to
   * read are the list after a project change moved the scope, or the
   * selected task's details. A list that no longer fits drops the view.
   */
  private async applyView({ view, request }: ViewRead): Promise<ApplyResult> {
    if (this.staleListRead(request.scope, request.projects)) return "dropped";

    this.patch(viewSettings(view));

    const removedProjects = this.reconcileProjects(view.projects);

    if (this.state.conversation && removedProjects) {
      const scope = this.state.scopeVersion;

      const context = await this.tool<PanelData>("get_panel_context", {
        conversation_id: this.state.conversation,
      });

      if (this.stale(scope)) return "done";

      this.applyProjectCandidate(context.panel_project_candidate);
    }

    this.restoreProject(view.projects);
    const version = this.state.scopeVersion;
    const stale = workersStale(this.state.workers, this.workersReadAt);
    if (stale) this.run(() => this.refreshWorkers(version));
    if (version !== request.scope) return "again";

    // A list read that lacks a newer selection, or holds other pages than the
    // list asks for now, would undo them.
    const outdated =
      lacksNewSelection(request.args.list, view.list, this.state.selected) ||
      otherPages(request.args.list, this.state.readCompletedPages);

    if (this.staleListRead(version, request.projects, outdated)) {
      return "dropped";
    }

    const tasks = tasksInScope(view.list.tasks, this.state);

    const merged = this.timing.merge("view", view.list.tasks.length, () => {
      if (!this.acceptTaskList(tasks, view.list, request)) {
        return "rejected";
      }

      const { pending } = request.args;

      if (pending && view.pending) {
        this.pendingUpdates.show(pending.conversation_id, view.pending.tasks);
      }

      return this.taskDetails.merge(request, view) ? "merged" : "stale";
    });

    if (merged === "rejected") return "done";

    await this.selection.shareIfDue();

    this.persistedDialogs.restore(tasks, version);
    if (merged === "stale") return this.stale(version) ? "dropped" : "partial";
    if (this.stale(version)) return "done";
    // Prefetch the selected task's change totals for the tab count. Do not hold
    // up the task list while Git reads in the background.
    this.run(() => this.changes.loadCountsIfStale());
    this.run(() => this.changes.loadChangesIfStale());

    return "done";
  }

  /** Project writes, and a newer selection a read lacks, make list reads stale. */
  private staleListRead(scope: number, generation: number, lacking = false) {
    return (
      this.stale(scope) || generation !== this.projectGeneration || lacking
    );
  }

  /** Reconciles removed approvals before reading tasks in the resulting scope. */
  private reconcileProjects(projects: Project[]) {
    const removed = this.state.projects.filter(
      (old) =>
        !projects.some((project) => project.repository === old.repository),
    );

    this.patch({ projects, projectsLoaded: true });

    const reset = projectRemovalReset(
      this.state,
      projects,
      removed,
      this.persistedDialogs.draft("delegate")?.repository,
    );

    if (reset === "repository") {
      this.clearProjectScope();
    } else if (reset === "scope") {
      this.invalidateScope({}, true);
    }

    return removed.length > 0;
  }

  /** Restores the URL's project only after confirming it is still approved. */
  private restoreProject(projects: Project[]) {
    const repository = this.restoredView?.repository;

    const row = projects.find(
      (row) => row.repository === repository && !row.missing,
    );

    if (row && repository !== this.state.repository) {
      this.invalidateScope({
        repository,
        project: row.project,
        revision: "HEAD",
      });
    }
  }

  /**
   * Reads worker readiness without holding up the task list.
   */
  private async refreshWorkers(version: number) {
    const workers = await this.readWorkers();
    if (this.stale(version)) return;
    this.workersReadAt = Date.now();
    this.patch({ workers, workersLoaded: true });
  }

  /** Publishes a task list with the user's selection intent and restored view. */
  private acceptTaskList(
    tasks: Task[],
    list: TaskList,
    intent: Pick<ViewRequest, "args" | "tab" | "selection" | "draftRead">,
  ) {
    const taskDialog = this.state.dialog;

    // A busy dialog survives invalidation; only invalidate its original scope.
    if (
      taskDialog &&
      taskDialog.scope === this.state.scopeVersion &&
      "task" in taskDialog &&
      !tasks.some((task) => task.id === taskDialog.task.id)
    ) {
      this.invalidateScope({}, true);

      return false;
    }

    const taskArrival = this.arrivals.update(tasks, this.state, {
      browsing: this.state.browsing || Boolean(this.restoredView),
      changedSelection: intent.selection !== this.selection.generation,
    });

    const previousSelected = this.state.selected;

    const restored = this.restoredView;

    const { selected, tab } = this.selection.reconcile(
      tasks,
      intent.tab,
      restored,
    );

    // The list controls come from the restored view while it resolves.
    const search = restored?.search ?? this.state.search;

    const filter = restored
      ? availableFilter(
          { ...this.state, tasks, search },
          restored.filter ?? this.state.filter,
        )
      : this.state.filter;

    // Don't persist defaults until the restored project and task resolve.
    const composing = restored?.composing;
    this.restoredView = undefined;
    this.viewStateReady = Boolean(this.viewState);

    this.patch({
      taskArrival: taskArrival?.id === selected ? undefined : taskArrival,
      tasks: this.taskActions.unread.settle(tasks),
      ...this.readCompletedPaging.accept(intent.args.list, list),
      draft: this.draftFollower.retainListed(
        tasks.find((task) => task.id === selected),
        intent.draftRead,
      ),
      taskListLoading: false,
      selected,
      // Keep each first history read pending across polls until it succeeds.
      loadingTaskHistory:
        selected === previousSelected
          ? this.state.loadingTaskHistory
          : selected,
      filter,
      search,
      tab,
    });

    if (composing) this.newTasks.open();
    // The default filter can turn out to be Done or All.
    this.readCompletedPaging.loadShown();

    return true;
  }

  dismissTaskArrival = () => this.patch({ taskArrival: undefined });

  async viewTaskArrival() {
    const arrival = taskArrivalTarget(this.state);
    if (arrival) await this.selection.select(arrival.id);
  }

  setSearch(search: string) {
    this.patch({ search });
    this.readCompletedPaging.searchChanged();
  }

  setFilter(filter: Filter) {
    this.patch({ filter });
    this.readCompletedPaging.loadShown();
  }

  /** Shares the selected task with the host's model. */
  async share() {
    if (this.disposed || !this.state.host.canShare) return;
    const selected = this.state.browsing ? undefined : this.state.selected;
    const task = selected ? findTask(this.state, selected) : undefined;

    await this.transport.share?.({
      selected_task: selected ?? null,
      selected_item: null,
      conversation_id: this.state.conversation ?? null,
      repository: task?.repository ?? this.state.repository ?? null,
      revision: task?.revision ?? this.state.revision,
    });
  }

  /**
   * Moves to a new scope and clears its tasks. `share` shares the selection
   * once the new scope's list settles it.
   */
  private invalidateScope(patch: Partial<Snapshot>, share = false) {
    this.selection.reset(share);
    const scopeVersion = this.state.scopeVersion + 1;
    const currentDialog = this.state.dialog;

    const resolvingInitialDelegateScope =
      currentDialog?.kind === "delegate" && !this.state.scopeKnown;

    const scopeSafeDialog =
      isSettingsPageDialog(currentDialog) || resolvingInitialDelegateScope
        ? { ...currentDialog, scope: scopeVersion }
        : undefined;

    if (!this.restoredView && !scopeSafeDialog) this.persistedDialogs.clear();

    const restoredSelection = this.restoredView?.browsing
      ? undefined
      : this.restoredView?.selected;

    this.patch({
      ...patch,
      scopeVersion,
      tasks: [],
      ...this.readCompletedPaging.reset(),
      taskListLoading: true,
      newTask: rescopedNewTask(this.state, patch, scopeVersion),
      ...selectionPatch(restoredSelection),
      browsing:
        this.restoredView?.browsing ??
        (this.state.browsing && !this.environment.wide()),
      ...(this.state.busy
        ? {
            formError:
              "The project or conversation changed while a request is in progress. Inspect its original outcome before retrying.",
          }
        : { dialog: scopeSafeDialog, formError: "" }),
    });
  }

  /** Forgets a removed project in the current and reload-restored view. */
  private clearProjectScope() {
    this.restoredView = undefined;

    this.invalidateScope(
      { repository: undefined, project: undefined, revision: "HEAD" },
      true,
    );
  }

  /** Applies host or service scope data; returns false when it carries no valid scope. */
  applyScope(data?: PanelData, refresh = true) {
    if (!data) return false;
    const scope = parsePanelScope(data.panel_scope);
    if (!scope) return false;

    const { conversation, repository, project, revision } = scope;

    if (
      !this.state.scopeKnown ||
      conversation !== this.state.conversation ||
      repository !== this.state.repository ||
      project !== this.state.project ||
      revision !== this.state.revision
    ) {
      this.invalidateScope({
        ...(conversation && PAGES[this.state.page].globalOnly
          ? { page: DEFAULT_PAGE }
          : {}),
        ...scope,
        scopeKnown: true,
      });
    }

    this.applyProjectCandidate(data.panel_project_candidate);
    this.applyOpeningTasks(data, scope);

    this.contextRead("ready");
    if (refresh) this.revisions.due();

    return true;
  }

  /** Opening data can show tasks before refresh while respecting a restored view. */
  private applyOpeningTasks(
    data: PanelData,
    scope: Pick<Snapshot, "conversation" | "repository" | "project">,
  ) {
    const restored = this.restoredView;
    const restoredTaskView = restored?.selected || restored?.browsing;

    const hostTaskId =
      typeof data.panel_selection?.task_id === "string" && !restoredTaskView
        ? data.panel_selection.task_id
        : undefined;

    if (Array.isArray(data.tasks)) {
      const tasks = tasksInScope(data.tasks, scope);

      // Opening data carries the full list, so select now as the refresh would
      // rather than showing the empty inspector until that read returns.
      this.patch({
        tasks: this.taskActions.unread.settle(tasks),
        readCompleted: unloadedCounts(data.read_completed),
        taskListLoading: false,
        ...(hostTaskId ? {} : this.selection.fallback(tasks)),
      });
    }

    if (hostTaskId) {
      // A host link shows its task under the restored view's list controls.
      this.patch({
        ...this.selection.chooseFromHost(hostTaskId, data.panel_selection?.tab),
        filter: restored?.filter ?? null,
        search: restored?.search ?? "",
      });

      this.readCompletedPaging.search();
    }
  }

  /** Lists and selects a task this panel just started. */
  private selectStarted(task: Task, sentDraft = Boolean(this.state.newTask)) {
    if (sentDraft) {
      this.session.remove("newTask", newTaskSessionId(this.state.conversation));
    }

    this.patch({
      tasks: [task, ...this.state.tasks.filter((item) => item.id !== task.id)],
      ...this.selection.chooseTask(task.id),
      repository: task.repository,
      project: task.project ?? undefined,
      revision: task.revision,
    });
  }

  private applyProjectCandidate(
    candidate: PanelData["panel_project_candidate"],
  ) {
    this.patch({
      projectCandidate:
        typeof candidate?.repository === "string"
          ? candidate.repository
          : undefined,
      projectCandidateAuto: candidate?.auto_register === true,
      projectCandidateGit: candidate?.git,
    });
  }

  /** Records the panel context read for the forms waiting on it. */
  private contextRead(status: "ready" | "error", error?: unknown) {
    this.newTasks.contextRead(status, error);
  }

  async changeProject(
    repository?: string,
    project = this.state.projects.find((row) => row.repository === repository)
      ?.project,
  ) {
    if (this.state.busy) return;
    this.invalidateScope({ repository, project, revision: "HEAD" });
    await this.refresh();
    await this.share();
  }

  async allChats() {
    if (this.state.busy || !this.state.conversation) return;

    this.invalidateScope({
      conversation: undefined,
      projectCandidate: undefined,
      projectCandidateAuto: false,
      filter: null,
      search: "",
    });

    await this.refresh();
    await this.share();
  }

  navigate(page: PageId) {
    if (!canNavigate(this.state, page)) return;

    if (this.state.page === "settings" && page !== "settings") {
      if (this.dismissGuard?.() === false) return;

      if (isSettingsPageDialog(this.state.dialog)) this.closeDialog();
    }

    this.patch({ page, formError: "", taskArrival: undefined });
  }

  manageProjects() {
    this.navigate("projects");
  }

  backToTasks() {
    this.navigate(DEFAULT_PAGE);
  }

  async settings() {
    if (this.state.dialog || this.state.busy) return;

    this.navigate("settings");
    if (this.state.page !== "settings") return;
    void this.panelSettings.open();
  }

  ensureSettingsLoaded() {
    if (
      this.state.page !== "settings" ||
      !this.state.connected ||
      this.state.dialog ||
      this.state.busy
    ) {
      return;
    }

    void this.panelSettings.open();
  }

  backFromSettings() {
    if (this.state.busy || this.state.page !== "settings") return;
    this.navigate(DEFAULT_PAGE);
  }

  /**
   * Opens the Advanced task dialog; `draft` prefills its fields, as when the
   * new-task composer hands its message and options over.
   */
  async delegate(draft?: PersistedDialogDraft) {
    if (this.state.dialog || this.state.busy) return;

    this.newTasks.openDelegate(undefined, undefined, draft);
  }

  open(dialog: OpenDialogRequest) {
    if (this.state.dialog || this.state.busy) return;

    this.patch({
      dialog: { ...dialog, scope: this.state.scopeVersion },
      formError: "",
    });
  }

  /** Prepares an editable Codex message; delivery happens only when the user submits. */
  prepareHandoff(task: Task, target: HandoffTarget, contextText?: string) {
    const previous = this.state.dialog;
    if (this.disposed || this.state.busy || !this.state.conversation) return;

    if (
      previous &&
      (previous.kind !== "file" ||
        previous.task.id !== task.id ||
        previous.scope !== this.state.scopeVersion)
    ) {
      return;
    }

    if (!this.state.tasks.some((current) => current.id === task.id)) return;

    const dialog: DialogState = {
      kind: "handoff",
      task,
      target,
      scope: this.state.scopeVersion,
    };

    // Seed the form before publishing it and keep its file preview underneath.
    this.persistedDialogs.seed(
      dialog,
      { message: handoffMessage(task, target, contextText) },
      Boolean(previous),
    );

    this.patch({ dialog, formError: "" });
  }

  /** Moves the open file preview to another of its task's changed files. */
  showChangedFile(path: string) {
    const { dialog } = this.state;
    if (dialog?.kind !== "file" || dialog.path === path) return;

    this.patch({ dialog: { ...dialog, path } });
  }

  /** Moves the open attachment preview to another of its message's attachments. */
  showAttachment(attachment: MessageAttachment) {
    const { dialog } = this.state;

    if (
      dialog?.kind !== "attachment" ||
      dialog.attachment.position === attachment.position
    ) {
      return;
    }

    this.patch({ dialog: { ...dialog, attachment } });
  }

  /**
   * Lets the open form veto closing, such as to confirm discarding edits.
   * The guard returns false to stay open. Saving closes without asking it.
   */
  private dismissGuard?: () => boolean;

  guardDismiss(guard: (() => boolean) | undefined) {
    this.dismissGuard = guard;
  }

  dismiss() {
    if (
      this.state.busy ||
      !this.state.dialog ||
      this.dismissGuard?.() === false
    ) {
      return;
    }

    this.closeDialog();
  }

  /** Run in the dialog’s original scope. A multi-step form returns false to keep it open. */
  async submit(
    operation: () => Promise<Task | void | false>,
    selectReturned = false,
    afterSuccess?: () => void,
    closeOnSuccess = true,
  ): Promise<boolean> {
    const dialog = this.state.dialog;
    if (!dialog || this.state.busy || this.disposed) return false;

    if (!formReadsReady(dialog)) return false;

    if (dialog.scope !== this.state.scopeVersion) {
      this.patch({
        formError:
          "The project or conversation changed. Close this form and reopen it in the current scope.",
      });

      return false;
    }

    this.patch({ busy: true, formError: "" });

    try {
      const task = await operation();
      if (this.isDisposed()) return false;

      if (dialog.scope !== this.state.scopeVersion) {
        throw new Error(
          "The project or conversation changed while this request was in progress. Inspect its outcome in the original scope before retrying.",
        );
      }

      if (task && selectReturned) this.selectStarted(task);

      afterSuccess?.();
      if (closeOnSuccess && task !== false) this.closeDialog();
      // The post-submit read covers changes received while the form was busy.
      this.revisions.clearPending();
    } catch (error) {
      this.patch({ formError: errorMessage(error) });

      return false;
    } finally {
      this.patch({ busy: false });
    }

    await this.refresh().catch(this.report);
    if (selectReturned) await this.share().catch(this.report);

    return true;
  }
}
