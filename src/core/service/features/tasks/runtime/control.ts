import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import { checkWaitingLimit } from "../../../../shared/tasks/conversation/waiting-limit.ts";
import {
  busyStatuses,
  type BudgetRaise,
  type InputAuthority,
  type Sender,
  type Task,
  type TaskMessage,
} from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { Attachments } from "../../attachments/attachments.ts";
import { moveLegacyAttachments } from "../../attachments/legacy-folder.ts";
import { Changes } from "../../changes/changes.ts";
import { projectRepository, type Projects } from "../../projects/projects.ts";
import { RunError } from "../../providers/run-error.ts";
import { type Provider } from "../../providers/types.ts";
import { Settings } from "../../settings/settings.ts";
import { Visuals } from "../../visuals/visuals.ts";
import { missingCheckout } from "../../workspaces/checkout.ts";
import { Workspaces } from "../../workspaces/workspace.ts";
import { checkCommand, taskCommands } from "../conversation/command-policy.ts";
import { Drafts } from "../conversation/drafts.ts";
import { SessionPrompts } from "../conversation/session-prompts.ts";
import { UpdateWaits } from "../conversation/updates.ts";
import { ActivityPages } from "../storage/activity-pages.ts";
import { ArchiveStore } from "../storage/archive-store.ts";
import { PendingUpdateStore } from "../storage/pending-update-store.ts";
import { PinStore } from "../storage/pin-store.ts";
import { Store } from "../storage/store.ts";
import { TaskFolders } from "../storage/task-folders.ts";
import { taskExists } from "../storage/task-rows.ts";
import { ActiveTurn } from "./active-turn.ts";
import {
  ARCHIVE_CLEANUP_INTERVAL_MS,
  cleanArchivedTasks,
} from "./archive-cleanup.ts";
import {
  raiseBudget,
  raisedBudget,
  runtimeSpent,
  validateBudgets,
} from "./budget.ts";
import { observeExecution } from "./execution-logging.ts";
import { executionOwner } from "./execution-owner.ts";
import { ProjectGuard } from "./project-guard.ts";
import { QueueWaits } from "./queue-wait.ts";
import {
  advanceQueue,
  clearQueuedMessages,
  commitQueue,
  editQueuedMessage,
  holdSteer,
  joinsUnsent,
  moveQueuedMessage,
  queueSent,
  queueSnapshot,
  recordMessage,
  recordQueueChange,
  requeue,
  restoreQueuedMessages,
  steerQueuedMessage,
  type QueuePlacement,
} from "./queue.ts";
import { commitSend } from "./send-acceptance.ts";
import { refuseAttachedCommand, sendAttached } from "./send-attachments.ts";
import {
  messageDelivery,
  SendRequests,
  type RecordSend,
  type SendOptions,
  type SentMessage,
} from "./send-requests.ts";
import { decideDelivery, uncertainSteer } from "./steer-delivery.ts";
import { TaskChanges } from "./task-changes.ts";
import { DeletionSelection, type ProjectSelection } from "./task-deletion.ts";
import { trustTaskFolder } from "./task-folder-trust.ts";
import { startTask, type StartArguments } from "./task-start.ts";
import { measureTaskWait, recordTaskTiming, sendRef } from "./timing.ts";
import { runTaskTurn } from "./turn-execution.ts";
import {
  endLostTurn,
  recordFinishedTurn,
  recordTurnFailure,
  rootReply,
} from "./turn-outcome.ts";
import { worker, workerStatus, type CatalogRead } from "./worker-status.ts";

export class Control {
  changes: Changes;
  /** Which tasks the user archived from the panel's lists. */
  archive: ArchiveStore;
  /** Which tasks the user pinned to the top of the task list. */
  pins: PinStore;
  /** Worker updates the parent agent still has to pick up. */
  pendingUpdates: PendingUpdateStore;
  active = new Map<string, ActiveTurn>();
  private deleting = new Set<string>();
  worktreeChanges = new TaskChanges();
  /** Pending provider archive changes, in request order for each task. */
  sessionArchiving = new TaskChanges();
  /** The running archive cleanup sweep, and the timer that starts the next. */
  private archiveCleanup?: Promise<void>;
  private archiveCleanupTimer?: NodeJS.Timeout;
  private sendRequests: SendRequests;
  /** Observes queue waits for the timing log. */
  private queueWaits = new QueueWaits();
  scheduling = false;
  stopped = false;
  /** Whether a newer service is taking over once running turns end. */
  draining = false;
  ownerWorker = hostname();
  private localOwner?: string;
  /** Native owners are local to the service data directory, across hostname changes. */
  sessionOwner(provider: string) {
    if (!this.providers.get(provider)?.retainsExecution) {
      return this.ownerWorker;
    }

    return (this.localOwner ??= executionOwner(dirname(this.workspaces.root)));
  }

  readonly prompts: SessionPrompts;
  settings: Settings;
  /** Running tasks' unfinished messages, kept in memory. */
  drafts: Drafts;
  /** The panels' update waits in flight. */
  updateWaits = new UpdateWaits();
  /** The panel's activity pages, with each task's tally of older events. */
  activity: ActivityPages;
  projects?: Projects;
  attachments: Attachments;
  /** Each task's data folder, `<data>/tasks/<task id>`, which holds its attachments and visuals. */
  taskData: TaskFolders;
  visuals: Visuals;
  /** The data directory, which holds the worktrees and task folders. */
  private data: string;
  private projectGuard = new ProjectGuard();
  constructor(
    public store: Store,
    public workspaces: Workspaces,
    public providers: Map<string, Provider>,
    public concurrency = 3,
  ) {
    this.data = dirname(workspaces.root);
    this.changes = new Changes(store);
    this.archive = new ArchiveStore(store);
    this.pins = new PinStore(store);
    this.pendingUpdates = new PendingUpdateStore(store);
    this.sendRequests = new SendRequests(store);

    this.settings = new Settings(
      store.database,
      () => [...providers.keys()],
      (id) => providerMetadata(id, providers.get(id)?.metadata),
      (owner) => store.markChanged(owner),
    );

    this.taskData = new TaskFolders(join(this.data, "tasks"));

    this.attachments = new Attachments(
      store,
      this.taskData,
      join(this.data, "staged", "attachments"),
    );

    this.visuals = new Visuals(store, this.taskData);

    this.prompts = new SessionPrompts(store, this.attachments);
    this.drafts = new Drafts(store.bus);
    this.activity = new ActivityPages(store);

    // Plan usage is the account's, so every owner's panel shows it.
    for (const provider of providers.values()) {
      provider.planUsage?.watch(() => store.sharedChanged());
    }
  }

  async recover() {
    const exists = (id: string) => taskExists(this.store.database.orm, id);

    try {
      await moveLegacyAttachments(this.data, this.attachments);
    } catch (error) {
      logError("attachments.move_failed", error);
    }

    try {
      await this.attachments.staged.sweep();
    } catch (error) {
      logError("attachments.sweep_failed", error);
    }

    try {
      await this.taskData.sweep(exists);
    } catch (error) {
      logError("task_data.sweep_failed", error);
    }

    // Workers exit with the service, so a turn never outlives it.
    for (const t of this.store.withStatus(busyStatuses)) {
      if (t.status === "queued") {
        this.queueWaits.queued(t.id, "recovery");
        continue;
      }

      endLostTurn(this.store, t, this.runsCommands(t), (cause) =>
        this.store.database.afterCommit(() =>
          this.queueWaits.queued(t.id, cause),
        ),
      );
    }

    void this.schedule();

    // Cleanup that fell due while the service was stopped runs now.
    this.cleanArchives();

    this.archiveCleanupTimer ??= setInterval(
      () => this.cleanArchives(),
      ARCHIVE_CLEANUP_INTERVAL_MS,
    ).unref();
  }

  /** Starts an archive cleanup sweep unless one is running. */
  private cleanArchives() {
    this.archiveCleanup ??= cleanArchivedTasks(this).finally(() => {
      this.archiveCleanup = undefined;
    });
  }

  /**
   * Whether no task is running, starting, queued or waiting, so stopping
   * interrupts nothing.
   */
  idle() {
    return (
      !this.scheduling &&
      !this.active.size &&
      !this.store.withStatus(busyStatuses).length
    );
  }

  workers() {
    return [...this.providers.values()].map(worker);
  }

  /**
   * Workers as tasks in `repository` would find them. An unapproved or unknown
   * folder reads what applies outside any project, so nothing launches there.
   */
  async availableWorkers(
    owner: string,
    repository?: string,
    catalog?: CatalogRead,
  ) {
    const folder =
      repository &&
      (await projectRepository(this, repository).catch(() => undefined));

    return Promise.all(
      [...this.providers.values()].map((provider) =>
        workerStatus(
          provider,
          this.settings.values(owner),
          folder || undefined,
          catalog,
        ),
      ),
    );
  }

  async start(...request: StartArguments) {
    const t = await startTask(this, this.projectGuard, ...request);

    this.queueWaits.queued(t.id, "start");
    void this.schedule();

    return t;
  }

  async schedule() {
    if (this.scheduling || this.stopped) return;
    this.scheduling = true;
    const scanStarted = performance.now();
    let taskCount = 0;
    let scannedCount = 0;

    try {
      const tasks = this.store.withStatus(["queued"]);
      taskCount = tasks.length;

      for (const t of tasks) {
        scannedCount++;
        if (this.active.size >= this.concurrency) break;

        if (this.deleting.has(t.id) || this.worktreeChanges.has(t.id)) continue;
        if (this.sessionArchiving.has(t.id)) continue;

        t.status = "starting";
        t.turn++;
        delete t.run_started_at;
        this.store.save(t);
        this.activate(t);
      }
    } finally {
      this.scheduling = false;

      recordTaskTiming({
        phase: "scheduler_scan",
        duration_ms: performance.now() - scanStarted,
        task_count: taskCount,
        scanned_count: scannedCount,
      });
    }
  }

  private activate(t: Task) {
    const completion = Promise.withResolvers<void>();
    const active = new ActiveTurn(t, this, completion.promise);

    this.active.set(t.id, active);
    this.queueWaits.ended(t.id, "success", t.turn);
    this.queueWaits.capacity(this.active.size >= this.concurrency);
    completion.resolve(observeExecution(t, () => this.executeTurn(active)));
  }

  private async executeTurn(a: ActiveTurn) {
    const t = a.task;
    const finishStorage = this.store.beginEventStorage(t.id, t.turn);
    const begin = Date.now();
    const costBefore = t.cost_usd ?? 0;

    const { signal } = a.abort;

    const worker = this.providers.get(t.provider);

    try {
      const provider = validateBudgets(worker, t);
      delete t.retry_pending;

      const output = await runTaskTurn(this, a, provider, begin);

      signal.throwIfAborted();
      a.reply = rootReply(a, output);
      t.status = "completed";
    } catch (caught) {
      recordTurnFailure(this.store, a, caught, !!worker?.retainsExecution);
    } finally {
      a.clearDeadline();

      const outcome = t.status;

      try {
        this.drafts.clear(t.id);

        recordFinishedTurn(this.store, a, begin, costBefore, worker, (cause) =>
          this.store.database.afterCommit(() =>
            this.queueWaits.queued(t.id, cause),
          ),
        );
      } finally {
        // Release even if recording the outcome fails. Settle metrics before the next turn.
        finishStorage(outcome, t.turn);
        this.active.delete(t.id);
        this.queueWaits.capacity(this.active.size >= this.concurrency);
        if (!this.stopped) queueMicrotask(() => void this.schedule());
      }
    }
  }

  private busy(task: Task) {
    return this.active.has(task.id) || busyStatuses.includes(task.status);
  }

  /** Whether the task's provider runs a message's slash command. */
  private runsCommands(t: Task) {
    return !!this.providers.get(t.provider)?.capabilities.slash_commands;
  }

  /** Holds execution controls while asynchronous deletion removes task resources. */
  private mutableTask(owner: string, id: string) {
    const task = this.store.get(id, owner);
    if (this.deleting.has(id)) throw new Error("Task is being deleted");

    return task;
  }

  trustTaskFolder(owner: string, id: string) {
    return trustTaskFolder(this, this.projectGuard, () =>
      this.currentTask(owner, id),
    );
  }

  /** Changes the display title, including the task held by an active turn. */
  rename(owner: string, id: string, title: string) {
    const task = this.currentTask(owner, id);
    const normalized = title.trim();

    if (!normalized || normalized.length > 200) {
      throw new Error("Task title must contain 1 to 200 characters");
    }

    task.title = normalized;
    this.store.save(task);

    return task;
  }

  /** Worktree actions wait until the task isn't running or about to. */
  idleWorktreeTask(owner: string, id: string) {
    const t = this.mutableTask(owner, id);

    if (this.busy(t)) {
      throw new Error(
        "Wait until the task stops before changing its worktree.",
      );
    }

    if (this.worktreeChanges.has(id)) {
      throw new Error("Wait until the current worktree change finishes.");
    }

    return t;
  }

  /**
   * Deletes idle tasks, their records, managed worktrees and branches.
   * Set `deleteAgentTask` to also remove their provider sessions, which
   * requires the confirmation from a current deletion preview.
   */
  async delete(
    owner: string,
    ids: string | string[],
    deleteAgentTask = false,
    confirmation?: string,
  ) {
    const selection = new DeletionSelection(
      this,
      owner,
      [ids].flat(),
      deleteAgentTask,
    );

    return this.discardSelection(selection, confirmation, () => ({
      status: "deleted" as const,
    }));
  }

  async taskDeletionPreview(
    owner: string,
    ids: string[],
    includeSession: boolean,
    project?: ProjectSelection,
  ) {
    return new DeletionSelection(
      this,
      owner,
      project || ids,
      includeSession,
    ).preview();
  }

  /** By default, remove only approvals for folders that are still missing. */
  removeMissingProjects(
    owner: string,
    paths: string[],
    confirmation?: string,
    deleteAgentTasks = false,
  ) {
    const { projects, projectGuard } = this;

    if (!projects) {
      throw new Error("Project management is unavailable in this service.");
    }

    if (paths.some((path) => projectGuard.isRemoving(path))) {
      throw new Error("Project task data is being removed");
    }

    if (confirmation) {
      const selection = new DeletionSelection(
        this,
        owner,
        { missing: paths },
        deleteAgentTasks,
      );

      return this.discardSelection(selection, confirmation, () =>
        projects.removeMissing(paths, true),
      );
    }

    return projects.removeMissing(paths, false, (repositories) => {
      if (repositories.some((path) => projectGuard.isRemoving(path))) {
        throw new Error("Project task data is being removed");
      }

      for (const path of repositories) projectGuard.stopStarts(path);
    });
  }

  /** Holds the whole batch against scheduling and new tasks before cleanup yields. */
  async removeProject(
    owner: string,
    repository: string,
    deleteTasks = false,
    confirmation?: string,
    deleteAgentTasks = false,
    discardChanges = false,
  ) {
    const projects = this.projects;

    if (!projects) {
      throw new Error("Project management is unavailable in this service.");
    }

    if (this.projectGuard.isRemoving(repository)) {
      throw new Error("Project task data is being removed");
    }

    const remove = () => projects.remove(repository, true);

    if (deleteTasks) {
      const selection = new DeletionSelection(
        this,
        owner,
        repository,
        deleteAgentTasks,
        discardChanges,
      );

      return this.discardSelection(selection, confirmation, remove);
    }

    this.projectGuard.stopStarts(repository);

    return remove();
  }

  /**
   * Keep the whole selection reserved through native cleanup and the caller's
   * final action. Pending work stops before cleanup, once the confirmation
   * holds, and the check runs again for what the stopping turns changed.
   */
  private async discardSelection<T>(
    selection: DeletionSelection,
    confirmation: string | undefined,
    finish: () => T,
  ) {
    const ids = selection.hold(this.deleting, confirmation);
    const { repositories, owner } = selection;
    for (const path of repositories) this.projectGuard.beginRemoval(path);

    try {
      await this.sessionArchiving.settle(ids);
      await this.worktreeChanges.settle(ids);

      // A stale review fails here, before any work stops.
      if (confirmation) await selection.preview(confirmation);
      const busy = ids.filter((id) => this.busy(this.store.get(id, owner)));

      if (busy.length) {
        // Keep queues on the task until deletion succeeds. Stopping can change the review.
        await this.stopEach(
          busy,
          (id) => this.active.get(id)?.task ?? this.store.get(id, owner),
          false,
        );

        if (confirmation) await selection.preview(confirmation);
      }

      for (const id of ids) {
        await selection.discard(id);
        this.queueWaits.ended(id, "aborted");
        await this.taskData.discard(id);
      }

      return await finish();
    } catch (error) {
      if (!repositories.length) throw error;
      throw new Error(
        `Project removal stopped. Saved approvals were not removed. Some task data may already be removed. ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      for (const id of ids) this.deleting.delete(id);
      for (const path of repositories) this.projectGuard.endRemoval(path);
      void this.schedule();
    }
  }

  /**
   * Interrupts a task's turn, or a queued or waiting task before its turn
   * starts. A plain interrupt pauses the queue and keeps pending steers at
   * its front; `sendPending` (interrupt and send now) starts the next turn
   * with them instead.
   */
  async interrupt(owner: string, id: string, sendPending = false) {
    return this.interruptTask(this.mutableTask(owner, id), sendPending);
  }

  /** Interrupts a task the caller has already read and checked. */
  private async interruptTask(t: Task, sendPending = false) {
    const { id, owner } = t;
    const a = this.active.get(id);

    if (a) {
      this.store.event(a.task, "task.control_requested", {
        status: "interrupted",
      });

      await measureTaskWait("interrupt_shutdown", { task_id: id }, () => {
        a.interrupt = sendPending ? "send" : "pause";
        a.abort.abort(new Error("interrupted"));

        return a.done;
      });

      return this.store.get(id, owner);
    }

    if (!busyStatuses.includes(t.status)) {
      throw new Error(`Cannot interrupt a ${t.status} task`);
    }

    t.status = "interrupted";
    t.completed_at = now();
    delete t.waiting_reason;

    commitQueue(this.store, t, () => {
      if (t.queue.length) t.queue_paused = true;
      this.store.event(t, "task.interrupted");
    });

    this.queueWaits.ended(id, "aborted");
    void this.schedule();

    return t;
  }

  /** Applies a budget increase to an idle task without starting a turn. */
  applyBudget(owner: string, id: string, raise: BudgetRaise) {
    const task = this.mutableTask(owner, id);

    if (this.busy(task)) {
      throw new Error("A task's budget can only be changed while it is idle.");
    }

    const { budget, raised } = raisedBudget(
      task,
      raise,
      this.providers.get(task.provider),
    );

    task.budget = budget;
    task.budget_raised_for_turn = raised;
    this.store.save(task);

    return task;
  }

  /**
   * Sends a message to a task. On an idle task every delivery starts the
   * next turn. While a turn runs, a steer goes into it at
   * the next tool boundary, a queued message waits for a turn of its own,
   * and an interrupt stops the turn and starts the next one with it and any
   * pending steers. A worker waiting for input can't be steered. `budget`
   * raises the task's budget first.
   */
  async send(
    owner: string,
    id: string,
    message: string,
    from: Sender,
    options: SendOptions = {},
  ) {
    const m: TaskMessage = { id: `msg_${randomUUID()}`, message, from };

    const send = async (record: RecordSend) => {
      const t = this.mutableTask(owner, id);
      const inputs = options.attachments ?? [];
      refuseAttachedCommand(this.runsCommands(t), message, inputs.length);

      if (this.projects && (await missingCheckout(t.repository))) {
        throw new Error("Restore the missing checkout to send messages.");
      }

      return sendAttached(this, t, m, inputs, (save) =>
        this.sendOnce(owner, id, m, save, options, record),
      );
    };

    return this.sendRequests.run(owner, id, from, message, options, send);
  }

  private async sendOnce(
    owner: string,
    id: string,
    m: TaskMessage,
    save: () => void,
    options: SendOptions,
    record: RecordSend,
  ): Promise<SentMessage> {
    await this.checkCommand(this.mutableTask(owner, id), m.message);
    let t = this.currentTask(owner, id);

    const heldQueue = (task: Task) =>
      uncertainSteer(task) ||
      task.retry_pending ||
      (!this.active.has(id) && runtimeSpent(task));

    const canFollowUp = (task: Task) => !this.busy(task) && !heldQueue(task);

    if (this.projects && canFollowUp(t)) {
      const projects = this.projects;

      await measureTaskWait(
        "repository_validation",
        { task_id: id, send_ref: sendRef(options.request_id) },
        () => projects.resolve(t.repository),
      );

      // The task can disappear or start a turn during project validation.
      t = this.currentTask(owner, id);

      if (!canFollowUp(t)) {
        return this.sendOnce(owner, id, m, save, options, record);
      }
    }

    const a = this.active.get(id);
    const delivery = messageDelivery(t, options);

    const accept = (
      state: SentMessage["state"],
      write: () => void,
    ): SentMessage => {
      commitSend(
        this.store,
        t,
        () => {
          if (options.budget) raiseBudget(t, options.budget);
          write();
          save();
          record(m.id, state);
        },
        options.request_id,
      );

      return { task: t, message_id: m.id, state };
    };

    if (heldQueue(t)) {
      checkWaitingLimit(t, 1);

      return accept("queued", () => {
        validateBudgets(this.providers.get(t.provider), t);
        queueSent(this.store, t, m, "queue");

        if (!heldQueue(t)) this.resumeTaskQueue(t);
      });
    }

    if (!this.busy(t)) {
      const held = !joinsUnsent(this.store, t, m.message, this.runsCommands(t));

      const sent = accept(held ? "queued" : "started", () => {
        validateBudgets(this.providers.get(t.provider), t);
        if (held) checkWaitingLimit(t, 1);
        const before = queueSnapshot(t);
        if (held) holdSteer(t, m);
        else this.store.messages.deliver(t.id, [m]);
        delete t.queue_paused;
        requeue(t);
        this.store.save(t);
        recordMessage(this.store, t, m, delivery);
        recordQueueChange(this.store, t, before);
        this.store.event(t, "task.queued");
        this.archive.unarchive(t);
      });

      this.queueWaits.queued(id, "followup");
      void this.schedule();

      return sent;
    }

    if (t.pending_input && delivery === "steer") {
      throw new Error(
        "The worker is waiting for input, so it can't be steered. Answer its request, or queue the message.",
      );
    }

    if (delivery !== "interrupt") checkWaitingLimit(t, 1);

    if (
      delivery === "queue" ||
      (!a && !joinsUnsent(this.store, t, m.message, this.runsCommands(t)))
    ) {
      return accept("queued", () => queueSent(this.store, t, m, delivery));
    }

    const result = accept(
      !a || delivery === "interrupt" ? "started" : "pending_steer",
      () => {
        if (a) t.pending_steers.push(m);
        else this.store.messages.deliver(t.id, [m]);
        recordMessage(this.store, t, m, delivery);
        this.store.save(t);
      },
    );

    if (a && delivery === "interrupt") {
      result.task = await this.interrupt(owner, id, true);
    } else if (a && !a.deliver(m)) {
      result.state = "queued";
      record(m.id, result.state);
    }

    return result;
  }

  /** The owned task, including the copy held by an active turn. */
  private currentTask(owner: string, id: string) {
    const stored = this.mutableTask(owner, id);

    return this.active.get(id)?.task ?? stored;
  }

  /** Sends a queued message into the busy task without changing its identity. */
  steerQueued(owner: string, id: string, messageId: string) {
    const t = this.currentTask(owner, id);
    const a = this.active.get(id);

    if (a?.abort.signal.aborted) throw new Error("Task was interrupted.");

    if (uncertainSteer(t)) {
      throw new Error("Resolve the earlier message first.");
    }

    const commands = this.runsCommands(t);
    const m = steerQueuedMessage(this.store, t, messageId, !!a, commands);
    if (a && m) a.deliver(m);

    return t;
  }

  /** Changes a queued message's text before it's sent. */
  async editQueued(
    owner: string,
    id: string,
    messageId: string,
    message: string,
  ) {
    await this.checkCommand(this.currentTask(owner, id), message);
    const t = this.currentTask(owner, id);

    const attached = this.attachments.list(t.id, messageId).length;
    refuseAttachedCommand(this.runsCommands(t), message, attached);
    editQueuedMessage(this.store, t, messageId, message);

    return t;
  }

  /** The slash commands a task can run, for suggestions. */
  commands(owner: string, id: string) {
    const t = this.store.get(id, owner);

    return taskCommands(this.providers.get(t.provider), t);
  }

  /**
   * Refuses a command the task's provider won't run in a task. It may wait for
   * command discovery, so callers read the task again afterwards.
   */
  private checkCommand(t: Task, message: string) {
    return checkCommand(this.providers.get(t.provider), t, message);
  }

  /** Moves a queued message to `index`, behind steers the worker already has. */
  moveQueued(owner: string, id: string, messageId: string, index: number) {
    const t = this.currentTask(owner, id);
    moveQueuedMessage(this.store, t, messageId, index);

    return t;
  }

  /** Removes a queued message; the parent agent can remove only its own. */
  removeQueued(owner: string, id: string, messageId: string, by: Sender) {
    return this.clearQueue(owner, id, messageId, by);
  }

  /** Removes the listed queued messages, or every one without a list. */
  clearQueue(
    owner: string,
    id: string,
    messages?: string | readonly string[],
    by?: Sender,
  ) {
    const t = this.currentTask(owner, id);
    clearQueuedMessages(this.store, t, messages, by);

    return t;
  }

  /**
   * Stops the tasks' turns at the same time and discards their waiting
   * messages, for the user who confirmed dropping that work. A message whose
   * delivery is uncertain is not sent again. Rejects with the first failure
   * once every task has settled.
   */
  async stopTasks(owner: string, ids: string[]) {
    await this.stopEach(ids, (id) => this.currentTask(owner, id), true);
  }

  private async stopEach(
    ids: string[],
    task: (id: string) => Task,
    discardQueue: boolean,
  ) {
    const stops = await Promise.allSettled(
      ids.map(async (id) => {
        if (this.busy(task(id))) await this.interruptTask(task(id));
        if (!discardQueue) return;

        // Stopping moves steers the turn hadn't taken to the queue.
        const t = task(id);
        if (!t.queue.length) return;

        commitQueue(this.store, t, () => {
          for (let held = uncertainSteer(t); held; held = uncertainSteer(t)) {
            decideDelivery(this.store, t, held.id, false);
          }
        });

        clearQueuedMessages(this.store, t);
      }),
    );

    const failed = stops.find((stop) => stop.status === "rejected");
    if (failed) throw failed.reason;
  }

  /**
   * Puts removed queued messages back, for the user's undo. A task that isn't
   * busy keeps them paused, and an archived task returns to the lists.
   */
  restoreQueued(owner: string, id: string, placements: QueuePlacement[]) {
    const t = this.currentTask(owner, id);

    restoreQueuedMessages(this.store, t, placements, this.busy(t), () =>
      this.archive.unarchive(t),
    );

    return t;
  }

  resolveSteer(
    owner: string,
    id: string,
    messageId: string,
    resend: boolean,
    authority: InputAuthority,
  ) {
    if (authority !== "user") {
      throw new Error("Only the user can resolve uncertain delivery.");
    }

    const t = this.currentTask(owner, id);

    if (this.store.messages.decided(t.id, messageId)) return t;

    commitQueue(this.store, t, () => {
      decideDelivery(this.store, t, messageId, resend);

      if (!uncertainSteer(t) && !t.retry_pending && !runtimeSpent(t)) {
        this.advanceQueue(t);
      }
    });

    return t;
  }

  resumeQueue(owner: string, id: string) {
    const t = this.currentTask(owner, id);

    if (uncertainSteer(t)) {
      throw new Error("Resolve the earlier message first.");
    }

    this.resumeTaskQueue(t);

    return t;
  }

  private resumeTaskQueue(t: Task) {
    commitQueue(this.store, t, () => this.advanceQueue(t));
  }

  private advanceQueue(t: Task) {
    if (runtimeSpent(t)) {
      throw new RunError(
        "runtime_budget_exhausted",
        "Raise or remove the runtime limit before resuming.",
      );
    }

    if (advanceQueue(this.store, t, this.busy(t))) {
      this.store.database.afterCommit(() => {
        this.queueWaits.queued(t.id, "resume");
        void this.schedule();
      });
    }
  }

  parentMayAnswer(task: Task) {
    const pending = task.pending_input;
    if (!pending || pending.required_decider === "user") return false;

    return (
      pending.kind === "question" ||
      (this.providers.get(task.provider)?.taskPolicy.parentMayApprove(task) ??
        false)
    );
  }

  input(
    owner: string,
    id: string,
    requestId: string,
    approved: boolean,
    input?: Record<string, unknown>,
    message?: string,
    authority: InputAuthority = "user",
  ) {
    const t = this.mutableTask(owner, id);

    if (t.pending_input?.id !== requestId) {
      throw new Error("Input request is stale");
    }

    if (authority !== "user" && !this.parentMayAnswer(t)) {
      throw new Error(
        "This permission requires user approval; use the approval buttons in the panel",
      );
    }

    const a = this.active.get(id);
    if (!a) throw new Error("No active input request");

    a.input.submit({ approved, input, message }, authority);

    return this.store.get(id, owner);
  }

  /**
   * Prepares for a newer service to take over: starts no more turns, then
   * waits up to `limit` ms for running ones to end. Queued tasks stay queued
   * for the next service. close() interrupts any turn still running.
   */
  async drain(limit: number) {
    this.stopped = true;
    this.draining = true;
    // Panels show that the service is updating.
    this.store.sharedChanged();
    let timer: NodeJS.Timeout | undefined;

    await Promise.race([
      Promise.allSettled([...this.active.values()].map((a) => a.done)),
      new Promise((resolve) => (timer = setTimeout(resolve, limit))),
    ]);

    clearTimeout(timer);
  }

  async close() {
    this.stopped = true;
    clearInterval(this.archiveCleanupTimer);

    const tasks = await Promise.allSettled(
      [...this.active].map(([id, active]) => {
        const t = this.store.find(id, active.task.owner);

        return !t || ["completed", "failed"].includes(t.status)
          ? active.done
          : this.interrupt(t.owner, id);
      }),
    );

    await this.sessionArchiving.settle();

    const providers = await Promise.allSettled(
      [...this.providers.values()].map(async (provider) => provider.close?.()),
    );

    // A worktree change saves the task when it finishes, and the cleanup
    // sweep records its task once its removal ends.
    await this.worktreeChanges.settle();
    await this.archiveCleanup;
    this.store.close();

    const errors = [...tasks, ...providers].flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );

    if (errors.length) {
      throw new AggregateError(errors, "Worker shutdown incomplete");
    }
  }
}
