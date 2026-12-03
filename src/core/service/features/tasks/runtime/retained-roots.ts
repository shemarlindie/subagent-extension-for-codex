import type { Task } from "../../../../shared/tasks/model.ts";
import type { Provider, RunContext } from "../../providers/types.ts";
import type { SessionPrompts } from "../conversation/session-prompts.ts";
import type { Store } from "../storage/store.ts";
import { runtimeDeadline } from "./budget.ts";
import type { Control } from "./control.ts";
import {
  deliverQueued,
  leaveOver,
  queueSnapshot,
  recordQueueChange,
} from "./queue.ts";
import { endPlan } from "./task-plan.ts";
import { recordRootReply, rootReply, type Active } from "./turn-outcome.ts";

/** Finishes and starts root turns on an execution that still owns descendants. */
export function retainedRoots(
  control: Pick<Control, "store" | "changes" | "stopped" | "drafts">,
  prompts: SessionPrompts,
  provider: Provider,
  task: Task,
  active: Active,
  transaction: Store["transaction"],
): Pick<NonNullable<RunContext["execution"]>, "publishRoot" | "nextRoot"> {
  const { store, changes } = control;

  return {
    publishRoot(output, completedAt) {
      const execution = task.execution;
      if (!execution || execution.root_finished) return;
      const start = task.run_started_at;
      if (!start) throw new Error("Missing start time for the retained turn.");

      store.recordEffect(() => {
        const before = queueSnapshot(task);

        if (
          task.pending_steers.some(
            (message) => message.submission === "attempted",
          )
        ) {
          task.queue_paused = true;
        }

        leaveOver(task);
        recordQueueChange(store, task, before);

        recordRootReply(store, task, rootReply(task, active, output));

        endPlan(store, task);

        store.event(task, "task.turn_ended", {
          turn: task.turn,
          outcome: "completed",
          runtime_ms: Math.max(0, completedAt - Date.parse(start)),
          cost_usd: null,
        });

        store.database.afterCommit(() => control.drafts.clear(task.id));
        execution.root_finished = true;
        delete execution.wrap_up;
        delete active.wrapUp;
        store.save(task);
      });
    },
    nextRoot(prepare) {
      const execution = task.execution;

      if (
        !execution?.root_finished ||
        control.stopped ||
        task.queue_paused ||
        !task.queue.length ||
        active.abort.signal.aborted
      ) {
        return;
      }

      return transaction(() => {
        const before = queueSnapshot(task);
        const message = task.queue.shift();

        if (!message || !task.run_started_at) {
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
        deliverQueued(store, task, message);

        const submission = prompts.unsentCommand(task, provider) ?? {
          text: prompts.resumedPrompt(task),
        };

        task.instructions_sent = store.messages.count(task.id);
        const state = prepare(task.next_submission_id ?? message.id);
        execution.state = state;
        recordQueueChange(store, task, before);
        store.save(task);

        return { state, submission };
      });
    },
  };
}
