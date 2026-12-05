import type { Provider, RunContext } from "../../providers/types.ts";
import type { ActiveTurn } from "./active-turn.ts";
import { runtimeDeadline } from "./budget.ts";
import type { Control } from "./control.ts";
import {
  deliverNext,
  finishSteers,
  queueSnapshot,
  recordQueueChange,
} from "./queue.ts";
import { publishTurn, rootReply } from "./turn-outcome.ts";

/** Finishes and starts root turns on an execution that still owns descendants. */
export function retainedRoots(
  control: Pick<
    Control,
    "store" | "changes" | "stopped" | "drafts" | "prompts"
  >,
  provider: Provider,
  active: ActiveTurn,
): Pick<NonNullable<RunContext["execution"]>, "publishRoot" | "nextRoot"> {
  const { store, changes, prompts } = control;
  const { task } = active;

  return {
    publishRoot(output, completedAt) {
      const execution = task.execution;
      if (!execution || execution.root_finished) return;
      const start = task.run_started_at;
      if (!start) throw new Error("Missing start time for the retained turn.");

      store.taskTransaction(task, () => {
        const before = queueSnapshot(task);

        finishSteers(task);
        recordQueueChange(store, task, before);

        publishTurn(store, task, rootReply(active, output), {
          turn: task.turn,
          outcome: "completed",
          runtime_ms: Math.max(0, completedAt - Date.parse(start)),
          cost_usd: null,
        });

        store.database.afterCommit(() => control.drafts.clear(task.id));
        execution.root_finished = true;
        delete execution.wrap_up;
        store.save(task);
      });
    },
    nextRoot(prepare) {
      const execution = task.execution;

      const next = task.queue[0];

      if (
        !execution?.root_finished ||
        control.stopped ||
        task.queue_paused ||
        !next ||
        active.abort.signal.aborted
      ) {
        return;
      }

      return store.taskTransaction(task, () => {
        const before = queueSnapshot(task);

        if (!task.run_started_at) {
          throw new Error("Missing retained turn or follow-up.");
        }

        const start = Date.now();

        task.runtime_ms += Math.max(0, start - Date.parse(task.run_started_at));

        task.run_started_at = new Date(start).toISOString();
        execution.deadline = runtimeDeadline(task, start);
        task.turn++;
        execution.turn = task.turn;
        execution.sent_before = task.instructions_sent;
        delete execution.root_finished;
        delete execution.retrying_held_turn;
        changes.clearTurn(task);
        store.event(task, "task.started", { turn: task.turn });
        deliverNext(store, task);

        const submission = prompts.resumedInput(task, provider);

        task.instructions_sent = store.messages.count(task.id);
        const state = prepare(task.next_submission_id ?? next.id);
        execution.state = state;
        recordQueueChange(store, task, before);
        store.save(task);

        return { state, submission };
      });
    },
  };
}
