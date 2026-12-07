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
      if (task.root_finished_at) return;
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

        store.database.afterCommit(() => {
          control.drafts.clear(task.id);
          delete active.wrap_up;
        });

        task.root_finished_at = new Date(completedAt).toISOString();
        store.save(task);
      });
    },
    nextRoot() {
      const next = task.queue[0];

      if (
        !task.root_finished_at ||
        control.stopped ||
        task.queue_paused ||
        !next ||
        active.abort.signal.aborted
      ) {
        return;
      }

      const sentBefore = task.instructions_sent;
      const start = Date.now();
      let deadline: number | null = null;

      const root = store.taskTransaction(task, () => {
        const before = queueSnapshot(task);

        if (!task.run_started_at) {
          throw new Error("Missing retained turn or follow-up.");
        }

        task.runtime_ms += Math.max(0, start - Date.parse(task.run_started_at));

        task.run_started_at = new Date(start).toISOString();
        // A spent budget throws here, which leaves the message queued.
        deadline = runtimeDeadline(task, start);
        task.turn++;
        delete task.root_finished_at;
        changes.clearTurn(task);
        store.event(task, "task.started", { turn: task.turn });
        deliverNext(store, task);

        const submission = prompts.resumedInput(task, provider);

        task.instructions_sent = store.messages.count(task.id);
        task.sent_before_turn = sentBefore;
        recordQueueChange(store, task, before);
        store.save(task);

        return {
          submissionId: task.next_submission_id ?? next.id,
          submission,
        };
      });

      // The new root turn's limits apply once it is saved. The armed timer reads the new deadline.
      active.sentBefore = sentBefore;
      active.deadline = deadline;

      return root;
    },
  };
}
