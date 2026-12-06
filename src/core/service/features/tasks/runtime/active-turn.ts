import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import type { Task, TaskMessage } from "../../../../shared/tasks/model.ts";
import type { WrapUp } from "../../../../shared/tasks/wrap-up-contract.ts";
import { RunError } from "../../providers/run-error.ts";
import type { Steer } from "../../providers/types.ts";
import { PendingInput } from "../input/pending-input.ts";
import type { Control } from "./control.ts";
import { commitQueue, holdSteer } from "./queue.ts";

/** Live controls for one worker execution, including any roots it retains. */
export class ActiveTurn {
  readonly abort = new AbortController();
  readonly input: PendingInput;
  interrupt?: "pause" | "send";
  sink?: (steer: Steer) => boolean;
  /** Providers without a durable execution hold their wrap-up here. */
  wrap_up?: WrapUp;
  reply?: EventPayloadMap["agent.reply"];
  costReported?: true;
  nativeCompletedAt?: number;
  /** The provider couldn't stop its worker, so the service locks and stops it. */
  workerRunning?: true;
  private ended = false;
  private timer?: NodeJS.Timeout;

  constructor(
    readonly task: Task,
    private control: Control,
    readonly done: Promise<void>,
  ) {
    this.input = new PendingInput(
      task,
      control.store,
      control.providers.get(task.provider)?.taskPolicy,
      this.abort.signal,
    );
  }

  clearDeadline() {
    clearTimeout(this.timer);
  }

  /** A turn that finished natively is never charged a later deadline. */
  finished(completedAt: number | undefined) {
    this.clearDeadline();
    this.nativeCompletedAt = completedAt;
    this.ended = true;
  }

  /** The checkpoint can extend or remove the deadline while children retain the worker. */
  armDeadline(deadline: number | null) {
    if (
      deadline === null ||
      this.ended ||
      this.timer ||
      this.abort.signal.aborted
    ) {
      return;
    }

    const t = this.task;

    const check = () => {
      const current = t.execution ? t.execution.deadline : deadline;
      if (current === null) return;
      const remaining = current - Date.now();

      if (remaining > 0) {
        this.timer = setTimeout(check, Math.min(remaining, 2_147_483_647));

        return;
      }

      this.abort.abort(new RunError("runtime_budget_exhausted"));
    };

    check();
  }

  /** Before the sink attaches, steers stay pending. A refused steer goes back to the queue. */
  deliver(steer: TaskMessage) {
    if (!this.sink) return true;
    const t = this.task;
    const text = this.control.prompts.delivered(t, steer);
    if (this.sink({ id: steer.id, text })) return true;

    commitQueue(this.control.store, t, () => {
      t.pending_steers = t.pending_steers.filter((m) => m.id !== steer.id);
      holdSteer(t, steer);
    });

    return false;
  }
}
