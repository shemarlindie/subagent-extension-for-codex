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
  /** The worker's wrap-up for the root turn's reply. */
  wrap_up?: WrapUp;
  reply?: EventPayloadMap["agent.reply"];
  costReported?: true;
  nativeCompletedAt?: number;
  /** The provider has the root turn's prompt and hasn't said whether its session got it. */
  prompted = false;
  /** When the current root turn runs out of time, or null without a limit. */
  deadline: number | null = null;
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

  /**
   * Records that the session has the prompt's messages. A turn that ends
   * without word from its provider counts them as received too.
   */
  promptReceived() {
    if (!this.prompted) return;
    const { store } = this.control;

    store.recordEffect(() => {
      store.messages.received(this.task.id, this.task.turn);
      store.database.afterCommit(() => (this.prompted = false));
    });
  }

  /** Keeps the prompt's messages for a later turn, even after they were reported sent. */
  holdPrompt() {
    const { store } = this.control;
    this.prompted = false;
    store.recordEffect(() => store.messages.held(this.task.id, this.task.turn));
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

  /**
   * Aborts the turn at its deadline. The timer rereads `deadline`, which a
   * retained root's next turn can extend or remove.
   */
  armDeadline(deadline: number | null) {
    this.deadline = deadline;

    if (
      deadline === null ||
      this.ended ||
      this.timer ||
      this.abort.signal.aborted
    ) {
      return;
    }

    const check = () => {
      const current = this.deadline;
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
