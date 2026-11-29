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

/** A question's answers, keyed by question, as Claude's AskUserQuestion takes them. */
const questionAnswers = z.record(z.string(), z.string());

/** Cancel a queued input without letting later requests bypass its predecessor. */
async function waitForInputSlot(previous: Promise<void>, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted);
      reject(new Error("Input interrupted"));
    };

    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();

    void previous.then(() => {
      signal.removeEventListener("abort", aborted);
      if (signal.aborted) reject(new Error("Input interrupted"));
      else resolve();
    });
  });
}

function inputReceipt(
  task: Task,
  replay: Pick<ExecutionInput, "key" | "required_decider"> | undefined,
) {
  if (!replay) return {};
  if (!task.execution) throw new Error("Missing execution for native input.");
  const inputs = (task.execution.inputs ??= []);
  const existing = inputs.find((input) => input.key === replay.key);

  if (existing) {
    if (existing.required_decider !== replay.required_decider) {
      throw new Error("Native request changed its approval authority.");
    }

    return { receipt: existing, replayed: true };
  }

  const receipt: ExecutionInput = { ...replay, id: randomUUID() };
  inputs.push(receipt);

  return { receipt, replayed: false };
}

function savedInputAnswer(
  task: Task,
  replay: Pick<ExecutionInput, "key" | "required_decider"> | undefined,
) {
  if (!replay) return;

  const receipt = task.execution?.inputs?.find(
    (input) => input.key === replay.key,
  );

  return receipt?.required_decider === replay.required_decider
    ? receipt.answer
    : undefined;
}

/** Serializes a turn's pending requests and resumes the worker when answered. */
export class PendingInput {
  private tail?: Promise<void>;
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

  get waiting() {
    return !!this.resolveInput;
  }

  /** Records who decided the request, with a question's answers, and resumes the worker. */
  submit(response: InputResponse, authority: InputAuthority) {
    const request = this.task.pending_input;

    if (!this.resolveInput || !request) {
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

    const answer = savedInputAnswer(t, replay);
    if (answer) return answer;

    const previous = this.tail ?? Promise.resolve();
    let release!: () => void;

    const released = new Promise<void>((resolve) => (release = resolve));

    this.tail = previous.then(() => released);

    const requested = performance.now();
    // Only the request holding the slot owns the shared waiting clock.
    let shown: number | undefined;
    let outcome: TimingOutcome = "success";

    try {
      await waitForInputSlot(previous, inputSignal);
      inputSignal.throwIfAborted();
      const { receipt, replayed } = inputReceipt(t, replay);
      if (receipt?.answer) return receipt.answer;
      t.status = "waiting";

      t.waiting_reason =
        kind === "question" ? "waiting_for_user" : "waiting_for_permission";

      t.pending_input = {
        id: receipt?.id ?? randomUUID(),
        ...(receipt && { required_decider: receipt.required_decider }),
        tool,
        kind,
        input,
        ...(presentation ? { presentation } : {}),
      };

      this.store.transaction(() => {
        this.store.save(t);

        if (!replayed) {
          this.store.event(t, "agent.input_required", {
            request: t.pending_input,
          });
        }
      });

      shown = this.waitingSince = performance.now();

      const response = await new Promise<InputResponse>((resolve, reject) => {
        const onAbort = () => {
          this.resolveInput = undefined;
          inputSignal.removeEventListener("abort", onAbort);

          if (receipt && t.pending_input?.id === receipt.id) {
            delete t.pending_input;
            delete t.waiting_reason;
            t.status = "running";
            this.store.save(t);
          }

          reject(new Error("Input interrupted"));
        };

        inputSignal.addEventListener("abort", onAbort, { once: true });

        this.resolveInput = (r, authority) => {
          this.saveDecision(r, authority, receipt);
          inputSignal.removeEventListener("abort", onAbort);
          this.resolveInput = undefined;
          resolve(r);
        };
      });

      return response;
    } catch (error) {
      outcome = timingOutcome(error, inputSignal);
      throw error;
    } finally {
      if (shown !== undefined) this.waitingSince = undefined;
      release();
      this.recordWait(kind, outcome, requested, shown);
    }
  };

  private saveDecision(
    response: InputResponse,
    authority: InputAuthority,
    receipt: ExecutionInput | undefined,
  ) {
    const t = this.task;
    const request = t.pending_input;
    if (!request) throw new Error("No active input request");
    const next: Task = { ...t, status: "running" };
    delete next.pending_input;
    delete next.waiting_reason;

    if (receipt && next.execution?.inputs) {
      next.execution = {
        ...next.execution,
        inputs: next.execution.inputs.map((input) =>
          input.id === receipt.id ? { ...input, answer: response } : input,
        ),
      };
    }

    const answers =
      request.kind === "question" && response.approved
        ? questionAnswers.safeParse(response.input?.answers).data
        : undefined;

    this.store.transaction(() => {
      this.store.save(next);

      this.store.event(next, "agent.input_decision", {
        request_id: request.id,
        approved: response.approved,
        authority,
        ...(answers && { answers }),
      });

      this.store.event(next, "agent.input_submitted", {
        approved: response.approved,
      });
    });

    // A failed write leaves the same prompt available for retry.
    Object.assign(t, next);
    delete t.pending_input;
    delete t.waiting_reason;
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
