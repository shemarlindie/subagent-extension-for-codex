import { randomUUID } from "node:crypto";

import { z } from "zod";

import type {
  ExecutionInput,
  InputAuthority,
  Task,
} from "../../../../shared/tasks/model.ts";
import type { ProviderTaskPolicy } from "../../providers/task-policy.ts";
import type { RunContext } from "../../providers/types.ts";
import {
  recordTaskTiming,
  timingOutcome,
  type TimingOutcome,
} from "../runtime/timing.ts";
import type { Store } from "../storage/store.ts";

type InputResponse = Awaited<ReturnType<RunContext["input"]>>;

/** Release the input shown to the user. Native replay receipts live on the execution. */
export function clearPendingInput(task: Task) {
  delete task.pending_input;
  delete task.waiting_reason;
}

/** A question's answers, keyed by question, as Claude's AskUserQuestion takes them. */
const questionAnswers = z.record(z.string(), z.string());

/** Cancel a queued input without letting later requests bypass its predecessor. */
async function waitForInputSlot(previous: Promise<void>, signal: AbortSignal) {
  const interrupted = Promise.withResolvers<never>();
  const abort = () => interrupted.reject(new Error("Input interrupted"));
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });

  try {
    await Promise.race([previous, interrupted.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

type Replay = Pick<ExecutionInput, "key" | "required_decider">;

function findReceipt(task: Task, replay?: Replay) {
  if (!replay) return;

  const receipt = task.execution?.inputs?.find(
    (input) => input.key === replay.key,
  );

  if (receipt && receipt.required_decider !== replay.required_decider) {
    throw new Error("Native request changed its approval authority.");
  }

  return receipt;
}

/** Serializes a turn's pending requests and resumes the worker when answered. */
export class PendingInput {
  private tail = Promise.resolve();
  private resolveInput?: (
    response: InputResponse,
    authority: InputAuthority,
  ) => void;

  /** Finished user waits; serialization keeps them from overlapping. */
  private waited = 0;
  private waitingSince?: number;

  /** How long this turn's requests have waited for the user so far. */
  get waitedMs() {
    const current =
      this.waitingSince === undefined
        ? 0
        : performance.now() - this.waitingSince;

    return this.waited + current;
  }

  constructor(
    private task: Task,
    private store: Store,
    /** Absent when the task's provider is no longer enabled, so its turn fails. */
    private policy: ProviderTaskPolicy | undefined,
    private abortSignal: AbortSignal,
  ) {}

  /** Records who decided the request, with a question's answers, and resumes the worker. */
  submit(response: InputResponse, authority: InputAuthority) {
    if (!this.resolveInput) {
      throw new Error("No active input request");
    }

    this.resolveInput(response, authority);
  }

  request: RunContext["input"] = async (
    tool,
    input,
    signal,
    presentation,
    replay,
  ) => {
    const t = this.task;

    const inputSignal = signal
      ? AbortSignal.any([this.abortSignal, signal])
      : this.abortSignal;

    if (inputSignal.aborted) throw new Error("Input interrupted");

    const policy = this.policy;
    if (!policy) throw new Error("Provider is not enabled");
    const kind = policy.inputKind(tool);

    const approved =
      kind === "question" ? undefined : policy.decideInput(t, tool);

    if (approved !== undefined) {
      this.store.event(t, "agent.permission_decided", {
        tool,
        input,
        approval_mode: t.approval_mode ?? "ask_user",
        approved,
        authority: "policy",
      });

      return {
        approved,
        message: approved
          ? undefined
          : "Execution denied by task approval mode",
      };
    }

    const answer = findReceipt(t, replay)?.answer;
    if (answer) return answer;

    const previous = this.tail;
    const slot = Promise.withResolvers<void>();
    this.tail = previous.then(() => slot.promise);

    const requested = performance.now();
    // Only the request holding the slot owns the shared waiting clock.
    let shown: number | undefined;
    let outcome: TimingOutcome = "success";

    try {
      await waitForInputSlot(previous, inputSignal);
      inputSignal.throwIfAborted();
      const receipt = findReceipt(t, replay);
      if (receipt?.answer) return receipt.answer;

      const id = receipt?.id ?? randomUUID();

      this.store.taskTransaction(t, () => {
        if (replay && !receipt) {
          if (!t.execution) {
            throw new Error("Missing execution for native input.");
          }

          (t.execution.inputs ??= []).push({ ...replay, id });
        }

        t.status = "waiting";

        t.waiting_reason =
          kind === "question" ? "waiting_for_user" : "waiting_for_permission";

        t.pending_input = {
          id,
          ...(replay && { required_decider: replay.required_decider }),
          tool,
          kind,
          input,
          ...(presentation && { presentation }),
        };

        this.store.save(t);

        if (!receipt) {
          this.store.event(t, "agent.input_required", {
            request: t.pending_input,
          });
        }
      });

      shown = this.waitingSince = performance.now();

      const response = await new Promise<InputResponse | undefined>(
        (resolve) => {
          const onAbort = () => {
            this.resolveInput = undefined;
            resolve(undefined);
          };

          this.resolveInput = (response, authority) => {
            this.saveDecision(response, authority);
            inputSignal.removeEventListener("abort", onAbort);
            this.resolveInput = undefined;
            resolve(response);
          };

          if (inputSignal.aborted) onAbort();
          else inputSignal.addEventListener("abort", onAbort, { once: true });
        },
      );

      if (response) return response;

      if (t.pending_input?.id === id) {
        clearPendingInput(t);
        t.status = "running";
        this.store.save(t);
      }

      throw new Error("Input interrupted");
    } catch (error) {
      outcome = timingOutcome(error, inputSignal);
      throw error;
    } finally {
      if (shown !== undefined) this.waitingSince = undefined;
      slot.resolve();
      this.recordWait(kind, outcome, requested, shown);
    }
  };

  private saveDecision(response: InputResponse, authority: InputAuthority) {
    const t = this.task;
    const request = t.pending_input;
    if (!request) throw new Error("No active input request");

    const answers =
      request.kind === "question" && response.approved
        ? questionAnswers.safeParse(response.input?.answers).data
        : undefined;

    this.store.taskTransaction(t, () => {
      const receipt = t.execution?.inputs?.find(
        (input) => input.id === request.id,
      );

      if (receipt) receipt.answer = response;
      clearPendingInput(t);
      t.status = "running";
      this.store.save(t);

      this.store.event(t, "agent.input_decision", {
        request_id: request.id,
        approved: response.approved,
        authority,
        ...(answers && { answers }),
      });

      this.store.event(t, "agent.input_submitted", {
        approved: response.approved,
      });
    });
  }

  /**
   * Records one request's wait for the user, from when it was shown, and how
   * long it waited before that behind earlier requests.
   */
  private recordWait(
    kind: string,
    outcome: TimingOutcome,
    requested: number,
    shown: number | undefined,
  ) {
    const ended = performance.now();
    const waited = shown === undefined ? 0 : ended - shown;
    this.waited += waited;

    recordTaskTiming({
      phase: "input_wait",
      task_id: this.task.id,
      turn: this.task.turn,
      input_kind: kind,
      outcome,
      duration_ms: waited,
      queued_ms: (shown ?? ended) - requested,
    });
  }
}
