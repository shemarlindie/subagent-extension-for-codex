import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

import { providerMetadata } from "../../../../shared/providers/metadata.ts";
import { checkWaitingLimit } from "../../../../shared/tasks/conversation/waiting-limit.ts";
import {
  pendingInputKind,
  roles,
  type BudgetRaise,
  type InputAuthority,
  type Sender,
  type Task,
  type TaskMessage,
} from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import { logError } from "../../../platform/logging/logger.ts";
import { Attachments } from "../../attachments/attachments.ts";
import { Changes } from "../../changes/changes.ts";
import { Projects } from "../../projects/projects.ts";
import { RunError } from "../../providers/run-error.ts";
import { type Provider } from "../../providers/types.ts";
import { Settings } from "../../settings/settings.ts";
import { Workspaces } from "../../workspaces/workspace.ts";
import { checkCommand, taskCommands } from "../conversation/command-policy.ts";
import { Drafts } from "../conversation/drafts.ts";
import { SessionPrompts } from "../conversation/session-prompts.ts";
import { UpdateWaits } from "../conversation/updates.ts";
import { PendingInput } from "../input/pending-input.ts";
import { ActivityPages } from "../storage/activity-pages.ts";
import { ArchiveStore } from "../storage/archive-store.ts";
import { PendingUpdateStore } from "../storage/pending-update-store.ts";
import { Store } from "../storage/store.ts";
import { taskExists } from "../storage/task-rows.ts";
import { raiseBudget, raisedBudget, validateBudgets } from "./budget.ts";
import { observeExecution } from "./execution-logging.ts";
import { executionOwner } from "./execution-owner.ts";
import { ProjectGuard } from "./project-guard.ts";
import { QueueWaits, type QueueCause } from "./queue-wait.ts";
import {
  advanceQueue,
  clearQueuedMessages,
  commitQueue,
  deliverQueued,
  editQueuedMessage,
  holdSteer,
  joinsUnsent,
  leaveOver,
  moveQueuedMessage,
  queueSent,
  queueSnapshot,
  recordMessage,
  recordQueueChange,
  removeQueuedMessage,
  requeue,
  restoreQueuedMessages,
  steerQueuedMessage,
  takeSteers,
  type QueuePlacement,
} from "./queue.ts";
import { runContext } from "./run-context.ts";
import { commitSend } from "./send-acceptance.ts";
import { refuseAttachedCommand, sendAttached } from "./send-attachments.ts";
import {
  SendRequests,
  type RecordSend,
  type SendOptions,
  type SentMessage,
} from "./send-requests.ts";
import { decideDelivery, uncertainSteer } from "./steer-delivery.ts";
import {
  confirmedTaskDeletion,
  projectDeletionTasks,
  taskDeletionPreview,
  type DeletionVersions,
} from "./task-deletion.ts";
import { startTask } from "./task-start.ts";
import { WorktreeChanges } from "./task-worktree.ts";
import { measureTaskWait, recordTaskTiming, sendRef } from "./timing.ts";
import { runTaskTurn } from "./turn-execution.ts";
import {
  holdReconciliation,
  interruptLostTurn,
  recordFinishedTurn,
  recordTurnFailure,
  type Active,
} from "./turn-outcome.ts";
import { type TurnStartupContext } from "./turn-startup.ts";
import { workerStatus } from "./worker-status.ts";

/** Statuses in which a task has a turn running, starting or about to. */
const BUSY: Task["status"][] = ["queued", "starting", "running", "waiting"];

const worker = (p: Provider) => ({
  provider: p.id,
  capabilities: p.capabilities,
  metadata: p.metadata,
  profiles: [...roles],
});

export class Control {
  changes: Changes;
  /** Which tasks the user archived from the panel's lists. */
  archive: ArchiveStore;
  /** Worker updates the parent agent still has to pick up. */
  pendingUpdates: PendingUpdateStore;
  active = new Map<string, Active>();
  private deleting = new Set<string>();
  worktreeChanges = new WorktreeChanges();
  /** Archive changes to provider sessions, run one after another. */
  sessionArchiving = Promise.resolve();
  private sendRequests: SendRequests;
  /** Observes queue waits for the timing log. */
  private queueWaits = new QueueWaits();
  private recovering = false;
  scheduling = false;
  stopped = false;
  /** Whether a newer service is taking over once running turns end. */
  draining = false;
  ownerWorker = hostname();
  private localOwner?: string;
  /** Native owners are local to the service data directory, across hostname changes. */
  sessionOwner(provider: string) {
    if (!this.providers.get(provider)?.recover) return this.ownerWorker;

    return (this.localOwner ??= executionOwner(dirname(this.workspaces.root)));
  }

  private prompts: SessionPrompts;
  settings: Settings;
  /** Running tasks' unfinished messages, kept in memory. */
  drafts: Drafts;
  /** The panels' update waits in flight. */
  updateWaits = new UpdateWaits();
  /** The panel's activity pages, with each task's tally of older events. */
  activity: ActivityPages;
  projects?: Projects;
  attachments: Attachments;
  private projectGuard = new ProjectGuard();
  constructor(
    public store: Store,
    public workspaces: Workspaces,
    public providers: Map<string, Provider>,
    public concurrency = 3,
  ) {
    this.changes = new Changes(store);
    this.archive = new ArchiveStore(store);
    this.pendingUpdates = new PendingUpdateStore(store);
    this.sendRequests = new SendRequests(store);

    this.settings = new Settings(
      store.database,
      () => [...providers.keys()],
      (id) => providerMetadata(id, providers.get(id)?.metadata),
      (owner) => store.markChanged(owner),
    );

    this.attachments = new Attachments(
      store,
      join(dirname(workspaces.root), "attachments"),
    );

    this.prompts = new SessionPrompts(store, this.attachments);
    this.drafts = new Drafts(store.bus);
    this.activity = new ActivityPages(store);

    // Plan usage is the account's, so every owner's panel shows it.
    for (const provider of providers.values()) {
      provider.planUsage?.watch(() => store.sharedChanged());
    }
  }

  async recover() {
    try {
      await this.attachments.sweep((id) =>
        taskExists(this.store.database.orm, id),
      );
    } catch (error) {
      logError("attachments.sweep_failed", error);
    }

    this.recovering = true;
    const reconciled: Promise<void>[] = [];

    for (const t of this.store.withStatus(BUSY)) {
      if (["starting", "running", "waiting"].includes(t.status)) {
        if (
          t.execution &&
          this.providers.get(t.provider)?.recover &&
          t.execution.owner === this.sessionOwner(t.provider) &&
          t.execution.turn === t.turn
        ) {
          delete t.pending_input;
          delete t.waiting_reason;
          t.status = "running";
          this.store.save(t);
          const ready = Promise.withResolvers<void>();
          reconciled.push(ready.promise);
          this.activate(t, ready.resolve);
        } else if (t.execution) {
          holdReconciliation(
            this.store,
            t,
            "The saved execution owner is unavailable.",
          );
        } else {
          interruptLostTurn(this.store, t);
        }
      } else {
        this.queueWaits.queued(t.id, "recovery");
      }
    }

    await Promise.all(reconciled);
    this.recovering = false;
    void this.schedule();
  }

  /**
   * Whether no task is running, starting, queued or waiting, so stopping
   * interrupts nothing.
   */
  idle() {
    return (
      !this.scheduling &&
      !this.active.size &&
      !this.store.withStatus(BUSY).length
    );
  }

  workers() {
    return [...this.providers.values()].map(worker);
  }

  /**
   * Workers as tasks in `repository` would find them. An unapproved or unknown
   * folder reads what applies outside any project, so nothing launches there.
   */
  async availableWorkers(owner: string, repository?: string) {
    const folder = repository && (await this.approvedFolder(repository));

    return Promise.all(
      [...this.providers.values()].map((provider) =>
        workerStatus(
          worker(provider),
          provider,
          this.settings.values(owner),
          folder || undefined,
        ),
      ),
    );
  }

  /** The project folder a path resolves to, or nothing when it isn't approved. */
  private async approvedFolder(path: string) {
    try {
      return await (this.projects
        ? this.projects.resolve(path)
        : this.workspaces.repository(path));
    } catch {
      return undefined;
    }
  }

  async start(
    owner: string,
    input: unknown,
    authority: InputAuthority = "user",
  ) {
    const t = await startTask(this, this.projectGuard, owner, input, authority);
    this.queueWaits.queued(t.id, "start");
    void this.schedule();

    return t;
  }

  async schedule() {
    if (this.scheduling || this.stopped || this.recovering) return;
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

        if (this.deleting.has(t.id) || this.worktreeChanges.has(t.id)) {
          continue;
        }

        t.status = "starting";
        if (!t.execution) t.turn++;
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

  private activate(t: Task, reconciled?: () => void) {
    const abort = new AbortController();

    const active: Active = {
      task: t,
      reconciled,
      abort,
      done: Promise.resolve(),
      input: new PendingInput(
        t,
        this.store,
        this.providers.get(t.provider)?.taskPolicy,
        abort.signal,
      ),
    };

    this.active.set(t.id, active);
    this.queueWaits.ended(t.id, "success", t.turn);
    this.queueWaits.capacity(this.active.size >= this.concurrency);
    active.done = this.execute(t, active);
  }

  execute(t: Task, a: Active) {
    return observeExecution(t, () => this.executeTurn(t, a));
  }

  private async executeTurn(t: Task, a: Active) {
    const finishStorage = this.store.beginEventStorage(t.id, t.turn);
    const recovery = t.execution;

    const begin =
      recovery && t.run_started_at ? Date.parse(t.run_started_at) : Date.now();

    let timer: NodeJS.Timeout | undefined;
    const costBefore = t.cost_usd ?? 0;

    const { signal } = a.abort;

    try {
      const provider = validateBudgets(this.providers.get(t.provider), t);
      const startup = this.turnStartup(t.provider);
      delete t.retry_pending;

      const arm = (deadline: number | null) => {
        if (deadline === null || timer || signal.aborted) return;

        const expire = () =>
          a.abort.abort(new RunError("runtime_budget_exhausted"));

        if (deadline <= Date.now()) expire();
        else timer = setTimeout(expire, deadline - Date.now());
      };

      const output = await runTaskTurn(
        startup,
        t,
        a,
        provider,
        begin,
        arm,
        (sentBefore) =>
          runContext(this, t, a, sentBefore, (steer) =>
            this.deliver(t, a, steer),
          ),
      );

      signal.throwIfAborted();
      this.drafts.clear(t.id);

      a.reply = {
        text: output.reply,
        turn: t.turn,
        ...(output.commandOutput ? { command_output: true as const } : {}),
        ...(a.wrapUp ? { wrap_up: a.wrapUp } : {}),
      };

      t.status = "completed";
    } catch (caught) {
      recordTurnFailure(
        this.store,
        t,
        a,
        caught,
        !!this.providers.get(t.provider)?.recover,
      );
    } finally {
      clearTimeout(timer);
      a.reconciled?.();

      await this.finishTurn(t, a, {
        runtime: Math.max(0, (a.nativeCompletedAt ?? Date.now()) - begin),
        costBefore,
        finishStorage,
      });
    }
  }

  private turnStartup(provider: string): TurnStartupContext {
    return {
      store: this.store,
      workspaces: this.workspaces,
      changes: this.changes,
      prompts: this.prompts,
      projects: this.projects,
      ownerWorker: this.sessionOwner(provider),
      settings: (owner) => this.settings.values(owner),
      branchPrefix: (owner) =>
        this.settings.values(owner).task.worktree_branch_prefix,
    };
  }

  /**
   * Records a turn's end whatever its outcome: its runtime,
   * the turn-ended and status events, and what follows it. The task is
   * released for scheduling even if recording fails.
   */
  private async finishTurn(
    t: Task,
    a: Active,
    turn: {
      runtime: number;
      costBefore: number;
      finishStorage: (status: string) => void;
    },
  ) {
    const outcome = t.status;

    try {
      this.drafts.clear(t.id);

      if (t.error_code === "turn_reconciliation_held" && t.execution) {
        holdReconciliation(this.store, t, t.error);
      } else {
        recordFinishedTurn(this.store, t, a, turn, (ended) =>
          this.endTurn(t, ended, a.sendPending),
        );
      }
    } finally {
      // Settle diagnostics before queued work can start and replace its counters.
      turn.finishStorage(outcome);
      // A failed write must not leave the task held as running.
      this.active.delete(t.id);
      this.queueWaits.capacity(this.active.size >= this.concurrency);
      if (!this.stopped) queueMicrotask(() => void this.schedule());
    }
  }

  /**
   * What follows a turn. Interrupt and send now starts the next turn with
   * the pending steers, though a command among others waits for a turn of
   * its own at the front of the queue. Otherwise steers the turn didn't take
   * move to the front of the queue; an interrupted or failed turn pauses the
   * queue, and a completed one goes straight on to the next queued message,
   * so the task never shows as completed in between.
   */
  private endTurn(
    t: Task,
    outcome: "completed" | "failed" | "interrupted",
    sendPending?: boolean,
  ) {
    const before = queueSnapshot(t);

    if (t.pending_steers.some((m) => m.submission === "attempted")) {
      sendPending = false;
      t.queue_paused = true;
    }

    if (sendPending && t.pending_steers.length) {
      this.store.messages.add(t.id, ...takeSteers(t, this.runsCommands(t)));
      requeue(t);
      this.queuedAfterCommit(t, "interrupt_send");
    } else {
      leaveOver(t);

      if (outcome !== "completed") {
        if (t.queue.length) t.queue_paused = true;
      } else if (!t.queue_paused) {
        const next = t.queue.shift();

        if (next) {
          deliverQueued(this.store, t, next);
          requeue(t);
          this.queuedAfterCommit(t, "queued_message");
        }
      }
    }

    recordQueueChange(this.store, t, before);
  }

  /** Starts observing a queue wait once the turn's end commits. */
  private queuedAfterCommit(t: Task, cause: QueueCause) {
    this.store.database.afterCommit(() => this.queueWaits.queued(t.id, cause));
  }

  /**
   * Sends a pending steer to the provider. One the turn can't take, such as
   * a command, waits at the front of the queue instead.
   */
  private deliver(t: Task, a: Active, steer: TaskMessage) {
    const text = this.prompts.delivered(t, steer);
    if (!a.sink || a.sink({ id: steer.id, text })) return true;
    const before = queueSnapshot(t);
    t.pending_steers = t.pending_steers.filter((m) => m.id !== steer.id);
    holdSteer(t, steer);
    commitQueue(this.store, t, before);

    return false;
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

  /** Changes the display title, including the task held by an active turn. */
  rename(owner: string, id: string, title: string) {
    const current = this.mutableTask(owner, id);
    const normalized = title.trim();

    if (!normalized || normalized.length > 200) {
      throw new Error("Task title must contain 1 to 200 characters");
    }

    const task = this.active.get(id)?.task ?? current;
    task.title = normalized;
    this.store.save(task);

    return task;
  }

  /** Worktree actions wait until the task isn't running or about to. */
  idleWorktreeTask(owner: string, id: string) {
    const t = this.mutableTask(owner, id);

    if (t.execution || this.active.has(id) || BUSY.includes(t.status)) {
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
   * Deletes a task and everything related to it: its events, stored requests
   * and a worktree task's worktree and branch,
   * uncommitted changes included. A running, queued or waiting task is
   * interrupted first, since deleting is the only way to end a task for good.
   * `deleteAgentTask` also deletes the provider's session, which the task
   * could otherwise continue from.
   */
  async delete(
    owner: string,
    ids: string | string[],
    deleteAgentTask = false,
    confirmation?: string,
  ) {
    const doomed = [...new Set([ids].flat())];
    for (const id of doomed) this.mutableTask(owner, id);
    for (const id of doomed) this.deleting.add(id);

    try {
      await this.worktreeChanges.settle(doomed);
      let versions: Map<string, DeletionVersions> | undefined;

      if (confirmation) {
        await confirmedTaskDeletion(
          this,
          owner,
          doomed,
          deleteAgentTask,
          confirmation,
        );

        // Stop every selected task, then verify the reviewed list again.
        for (const id of doomed) {
          const active = this.active.get(id);
          if (active) await this.interruptActive(owner, id, active);
        }

        const prepared = await confirmedTaskDeletion(
          this,
          owner,
          doomed,
          deleteAgentTask,
          confirmation,
        );

        versions = prepared.versions;
      }

      for (const id of doomed) {
        await this.deleteResources(
          owner,
          id,
          deleteAgentTask,
          versions?.get(id),
        );
      }
    } finally {
      for (const id of doomed) this.deleting.delete(id);
      // A task queued while held starts if deletion failed.
      void this.schedule();
    }

    return { status: "deleted" as const };
  }

  taskDeletionPreview(
    owner: string,
    ids: string[],
    includeSession: boolean,
    project?: string,
  ) {
    return taskDeletionPreview(this, owner, ids, includeSession, project);
  }

  /** Holds the whole batch against scheduling and new tasks before cleanup yields. */
  async removeProject(
    owner: string,
    repository: string,
    deleteTasks = false,
    confirmation?: string,
    deleteAgentTasks = false,
  ) {
    if (!this.projects) {
      throw new Error("Project management is unavailable in this service.");
    }

    if (this.projectGuard.isRemoving(repository)) {
      throw new Error("Project task data is being removed");
    }

    if (!deleteTasks) {
      this.projectGuard.stopStarts(repository);

      return this.projects.remove(repository, true);
    }

    const tasks = projectDeletionTasks(this, owner, repository);

    const ids = new Set(tasks.map((task) => task.id));

    if (tasks.some((task) => this.deleting.has(task.id))) {
      throw new Error(
        "A project task is already being removed. Wait and retry.",
      );
    }

    this.projectGuard.beginRemoval(repository);
    for (const id of ids) this.deleting.add(id);

    try {
      await this.worktreeChanges.settle(ids);

      if (confirmation) {
        await confirmedTaskDeletion(
          this,
          owner,
          [...ids],
          deleteAgentTasks,
          confirmation,
          repository,
        );
      }

      // Keep the whole batch locked until every turn has finished stopping.
      const stopped = await Promise.allSettled(
        tasks.map((task) => {
          const active = this.active.get(task.id);

          return active
            ? this.interruptActive(owner, task.id, active)
            : Promise.resolve();
        }),
      );

      const failure = stopped.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;

      const prepared = confirmation
        ? await confirmedTaskDeletion(
            this,
            owner,
            [...ids],
            deleteAgentTasks,
            confirmation,
            repository,
          )
        : undefined;

      for (const task of tasks) {
        await this.deleteResources(
          owner,
          task.id,
          deleteAgentTasks,
          prepared?.versions.get(task.id),
        );
      }

      return this.projects.remove(repository, true);
    } catch (error) {
      throw new Error(
        `Project removal stopped; its approval is retained. Some extension task data may already be removed. ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      this.projectGuard.endRemoval(repository);
      for (const id of ids) this.deleting.delete(id);
      void this.schedule();
    }
  }

  private async deleteResources(
    owner: string,
    id: string,
    deleteAgentTask: boolean,
    versions?: DeletionVersions,
  ) {
    try {
      const a = this.active.get(id);
      if (a) await this.interruptActive(owner, id, a);
      const t = this.store.get(id, owner);

      // Keep the local task available to retry if provider cleanup fails.
      if (deleteAgentTask && t.session_id) {
        const provider = this.providers.get(t.provider);

        if (!provider?.deleteSession) {
          throw new Error("Provider session deletion is unavailable");
        }

        await provider.deleteSession(t, versions?.session);
      }

      await this.workspaces.discard(t, versions?.workspace);
      this.store.delete(id, owner);
      this.queueWaits.ended(id, "aborted");

      await this.attachments.discard(id);

      return { status: "deleted" as const };
    } finally {
      this.deleting.delete(id);
    }
  }

  /**
   * Interrupts a task's turn, or a queued or waiting task before its turn
   * starts. A plain interrupt pauses the queue and keeps pending steers at
   * its front; `sendPending` (interrupt and send now) starts the next turn
   * with them instead.
   */
  async interrupt(owner: string, id: string, sendPending = false) {
    const t = this.mutableTask(owner, id);
    const a = this.active.get(id);

    if (a) {
      a.sendPending = sendPending;

      return this.interruptActive(owner, id, a);
    }

    if (!BUSY.includes(t.status)) {
      throw new Error(`Cannot interrupt a ${t.status} task`);
    }

    t.status = "interrupted";
    t.completed_at = now();
    delete t.waiting_reason;
    const before = queueSnapshot(t);
    if (t.queue.length) t.queue_paused = true;

    commitQueue(this.store, t, before, () =>
      this.store.event(t, "task.interrupted"),
    );

    this.queueWaits.ended(id, "aborted");
    void this.schedule();

    return t;
  }

  /** Stops a running turn and waits until its end is recorded. */
  private async interruptActive(owner: string, id: string, a: Active) {
    // Mark the execution's object through its abort callback, then await
    // durable finalization.
    a.stopStatus = "interrupted";

    this.store.event(a.task, "task.control_requested", {
      status: "interrupted",
    });

    await measureTaskWait("interrupt_shutdown", { task_id: id }, () => {
      a.abort.abort(new Error("interrupted"));

      return a.done;
    });

    return this.store.get(id, owner);
  }

  /** Applies a budget increase to an idle task without starting a turn. */
  applyBudget(owner: string, id: string, raise: BudgetRaise) {
    const task = this.mutableTask(owner, id);

    if (this.active.has(id) || BUSY.includes(task.status)) {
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
   * next turn (see `followUp`). While a turn runs, a steer goes into it at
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
    const delivery = options.delivery ?? "steer";
    await this.checkCommand(this.mutableTask(owner, id), m.message);
    const stored = this.mutableTask(owner, id);
    const a = this.active.get(id);

    const t = a?.task ?? stored;

    if (uncertainSteer(t) || t.retry_pending) {
      checkWaitingLimit(t, 1);

      commitSend(
        this.store,
        t,
        () => {
          if (options.budget) raiseBudget(t, options.budget);
          queueSent(this.store, t, m, "queue");
          save();
          record(m.id, "queued");
        },
        options.request_id,
      );

      return { task: t, message_id: m.id, state: "queued" };
    }

    if (!a && !BUSY.includes(t.status)) {
      return this.followUp(owner, id, m, save, options, record);
    }

    if (t.pending_input && delivery === "steer") {
      throw new Error(
        "The worker is waiting for input, so it can't be steered. Answer its request, or queue the message.",
      );
    }

    // An interrupt starts a turn with its message, so it never waits.
    if (delivery !== "interrupt") checkWaitingLimit(t, 1);

    // A turn waiting to start takes a steer with its unsent messages, unless
    // one of them is a command, which then waits at the front of the queue.
    const held =
      !a && !joinsUnsent(this.store, t, m.message, this.runsCommands(t));

    if (delivery === "queue" || held) {
      commitSend(
        this.store,
        t,
        () => {
          if (options.budget) raiseBudget(t, options.budget);
          queueSent(this.store, t, m, delivery);
          save();
          record(m.id, "queued");
        },
        options.request_id,
      );

      return { task: t, message_id: m.id, state: "queued" as const };
    }

    commitSend(
      this.store,
      t,
      () => {
        if (options.budget) raiseBudget(t, options.budget);
        if (!a) this.store.messages.add(t.id, m);
        else t.pending_steers.push(m);
        recordMessage(this.store, t, m, delivery);
        save();
        this.store.save(t);

        record(
          m.id,
          !a || delivery === "interrupt" ? "started" : "pending_steer",
        );
      },
      options.request_id,
    );

    if (!a) return { task: t, message_id: m.id, state: "started" as const };

    if (delivery === "interrupt") {
      await this.interrupt(owner, id, true);

      return {
        task: this.store.get(id, owner),
        message_id: m.id,
        state: "started" as const,
      };
    }

    const pending = this.deliver(t, a, m);
    if (!pending) record(m.id, "queued");

    return {
      task: t,
      message_id: m.id,
      state: pending ? ("pending_steer" as const) : ("queued" as const),
    };
  }

  /**
   * Starts an idle task's next turn with a message: it resumes the task's
   * session, or starts a new one when it can't, and recreates a removed
   * worktree. Sending resumes a paused queue, whose messages follow.
   */
  private async followUp(
    owner: string,
    id: string,
    m: TaskMessage,
    save: () => void,
    options: SendOptions,
    record: RecordSend,
  ): Promise<SentMessage> {
    let t = this.mutableTask(owner, id);

    if (this.active.has(id) || BUSY.includes(t.status)) {
      throw new Error("The task is busy; wait until its turn ends.");
    }

    const { projects } = this;

    if (projects) {
      await measureTaskWait(
        "repository_validation",
        { task_id: id, send_ref: sendRef(options.request_id) },
        () => projects.resolve(t.repository),
      );
    }

    // Recheck after the awaits, so deletion can't resurrect a task. A turn
    // that started meanwhile takes the message as a running-task send.
    const current = this.mutableTask(owner, id);

    if (
      this.active.has(id) ||
      BUSY.includes(current.status) ||
      current.retry_pending ||
      uncertainSteer(current)
    ) {
      return this.sendOnce(owner, id, m, save, options, record);
    }

    t = current;
    if (options.budget) raiseBudget(t, options.budget);
    validateBudgets(this.providers.get(t.provider), t);

    const before = queueSnapshot(t);

    commitSend(
      this.store,
      t,
      () => {
        this.store.messages.add(t.id, m);
        save();
        delete t.queue_paused;
        requeue(t);
        this.store.save(t);
        recordMessage(this.store, t, m, options.delivery ?? "steer");
        recordQueueChange(this.store, t, before);
        this.store.event(t, "task.queued");
        // A task that runs again is back in the user's lists.
        this.archive.unarchive(t);
        record(m.id, "started");
      },
      options.request_id,
    );

    this.queueWaits.queued(id, "followup");
    void this.schedule();

    return { task: t, message_id: m.id, state: "started" };
  }

  /** The task's queue, as Control holds it while a turn runs. */
  private queueTask(owner: string, id: string) {
    const stored = this.mutableTask(owner, id);

    return this.active.get(id)?.task ?? stored;
  }

  /** Sends a queued message into the busy task without changing its identity. */
  steerQueued(owner: string, id: string, messageId: string) {
    const t = this.queueTask(owner, id);
    const a = this.active.get(id);

    if (a?.abort.signal.aborted) throw new Error("Task was interrupted.");

    if (uncertainSteer(t)) {
      throw new Error("Resolve the earlier message first.");
    }

    const commands = this.runsCommands(t);
    const m = steerQueuedMessage(this.store, t, messageId, !!a, commands);
    if (a) this.deliver(t, a, m);

    return t;
  }

  /** Changes a queued message's text before it's sent. */
  async editQueued(
    owner: string,
    id: string,
    messageId: string,
    message: string,
  ) {
    await this.checkCommand(this.queueTask(owner, id), message);
    const t = this.queueTask(owner, id);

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
    const t = this.queueTask(owner, id);
    moveQueuedMessage(this.store, t, messageId, index);

    return t;
  }

  /** Removes a queued message; the parent agent can remove only its own. */
  removeQueued(owner: string, id: string, messageId: string, by: Sender) {
    const t = this.queueTask(owner, id);
    removeQueuedMessage(this.store, t, messageId, by);

    return t;
  }

  /** Removes the listed queued messages, or every one without a list. */
  clearQueue(owner: string, id: string, messageIds?: readonly string[]) {
    const t = this.queueTask(owner, id);
    clearQueuedMessages(this.store, t, messageIds);

    return t;
  }

  /**
   * Puts removed queued messages back, for the user's undo. A task that isn't
   * busy keeps them paused, and an archived task returns to the lists.
   */
  restoreQueued(owner: string, id: string, placements: QueuePlacement[]) {
    const t = this.queueTask(owner, id);
    const busy = this.active.has(id) || BUSY.includes(t.status);

    // A task with messages queued again is back in the user's lists.
    restoreQueuedMessages(this.store, t, placements, busy, () =>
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

    const t = this.queueTask(owner, id);

    return this.store.transaction(() => {
      const before = queueSnapshot(t);
      if (!decideDelivery(this.store, t, messageId, resend)) return t;
      if (!uncertainSteer(t) && !t.retry_pending) this.advanceQueue(t);
      this.store.save(t);
      recordQueueChange(this.store, t, before);

      return t;
    });
  }

  resumeQueue(owner: string, id: string) {
    const t = this.queueTask(owner, id);

    if (uncertainSteer(t)) {
      throw new Error("Resolve the earlier message first.");
    }

    const before = queueSnapshot(t);

    return this.store.transaction(() => {
      this.advanceQueue(t);
      this.store.save(t);
      recordQueueChange(this.store, t, before);

      return t;
    });
  }

  private advanceQueue(t: Task) {
    if (
      t.execution &&
      (t.execution.owner !== this.sessionOwner(t.provider) ||
        !this.providers.get(t.provider)?.recover)
    ) {
      throw new Error("The original execution owner is unavailable.");
    }

    if (
      advanceQueue(
        this.store,
        t,
        this.active.has(t.id) || BUSY.includes(t.status),
      )
    ) {
      this.store.database.afterCommit(() => {
        this.queueWaits.queued(t.id, "resume");
        void this.schedule();
      });
    }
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

    if (
      pendingInputKind(t.pending_input) !== "question" &&
      authority !== "user" &&
      !this.providers.get(t.provider)?.taskPolicy.parentMayApprove(t)
    ) {
      throw new Error(
        "This permission requires user approval; use the approval buttons in the panel",
      );
    }

    const a = this.active.get(id);
    if (!a?.input.waiting) throw new Error("No active input request");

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

    const tasks = await Promise.allSettled(
      [...this.active].map(([id, active]) => {
        const t = this.store.all().find((t) => t.id === id);

        return !t || ["completed", "failed"].includes(t.status)
          ? active.done
          : this.interrupt(t.owner, id);
      }),
    );

    const providers = await Promise.allSettled(
      [...this.providers.values()].map(async (provider) => provider.close?.()),
    );

    // A worktree change saves the task when it finishes.
    await this.worktreeChanges.settle();
    this.store.close();

    const errors = [...tasks, ...providers].flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );

    if (errors.length) {
      throw new AggregateError(errors, "Worker shutdown incomplete");
    }
  }
}
