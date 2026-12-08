import type { EventPayloadMap } from "../../../../shared/events/event-contract.ts";
import type { EventType } from "../../../../shared/events/event-types.ts";
import { eventPayload } from "../../../../shared/events/payload.ts";
import { withSessionOption } from "../../../../shared/providers/options.ts";
import type { Provider, RunContext } from "../../providers/types.ts";
import type { ActiveTurn } from "./active-turn.ts";
import type { Control } from "./control.ts";
import { retainedRoots } from "./retained-roots.ts";
import { rejectedSteer, submittingSteer } from "./steer-delivery.ts";
import { markPlanStale, planRecorder } from "./task-plan.ts";
import { wrapUpRecorder } from "./task-wrap-up.ts";

/** What the provider calls back into while the turn runs. */
export function runContext(
  c: Control,
  a: ActiveTurn,
  provider: Provider,
): RunContext {
  const t = a.task;
  const planUpdated = planRecorder(c.store, t);
  const retains = !!provider.retainsExecution;

  return {
    task: t,
    execution: retains
      ? {
          ...retainedRoots(c, provider, a),
          submissionId: t.next_submission_id,
          submitting: (id) => submittingSteer(c.store, t, id),
          rejected: (id) => rejectedSteer(c.store, t, id),
          closeSteers: () => {
            delete a.sink;
          },
          terminal: (completedAt) => a.finished(completedAt),
        }
      : undefined,
    taskFolder: c.taskData.folder(t.id),
    attachments: c.attachments.folder(t.id),
    fileChanged: (edit, turn) => c.changes.record(t, edit, turn),
    editUnrecorded: (path, source, turn) =>
      c.changes.unrecorded(t, path, source, turn),
    signal: a.abort.signal,
    promptSent: () => {
      delete t.sent_before_turn;
      c.store.save(t);
    },
    promptHeld: () => {
      t.instructions_sent = a.sentBefore;
      if (retains) t.retry_pending = true;
    },
    acceptSteers: (sink) => {
      a.sink = sink;

      // Steers sent before the provider was ready go now.
      for (const steer of [...t.pending_steers]) {
        a.deliver(steer);
      }
    },
    steerTaken: (id) => {
      const index = t.pending_steers.findIndex((m) => m.id === id);
      const taken = t.pending_steers[index];
      if (!taken) return;

      c.store.taskTransaction(t, () => {
        t.pending_steers.splice(index, 1);
        // The session has it now, like the turn's prompt.
        c.store.messages.add(t.id, taken);
        t.instructions_sent = c.store.messages.count(t.id);
        markPlanStale(t.plan);
        // The work goes on, so the worker wraps up again when done.
        c.store.database.afterCommit(() => delete a.wrap_up);
        c.store.save(t);
        c.store.event(t, "task.steer_taken", { message_id: id });
      });

      const next = t.pending_steers[0];

      if (retains && next && !next.submission) {
        c.store.database.afterCommit(() =>
          queueMicrotask(() => {
            if (t.pending_steers[0]?.id === next.id) a.deliver(next);
          }),
        );
      }
    },
    planUpdated,
    visuals: c.visuals.prepare(t.id),
    visualShown: (title, path, replaces) =>
      c.visuals.showStaged(t, title, path, replaces),
    fileShown: (title, path) => c.visuals.show(t, title, path),
    wrappedUp: wrapUpRecorder(a, planUpdated),
    delta: (messageId, text) => c.drafts.append(t.owner, t.id, messageId, text),
    emit: <K extends EventType, D extends EventPayloadMap[K]>(
      type: K,
      data: D,
      occurredAt?: string,
    ) => {
      const event = c.store.recordEffect(() => {
        const event = c.store.event(t, type, data, occurredAt);

        const completed = eventPayload(event, "agent.completed");

        if (typeof completed?.cost_usd === "number") {
          a.costReported = true;
          // The provider reports the session's cumulative cost, which
          // includes the turns a resumed session already ran. One lower
          // than before started counting again.
          const before = t.session_cost_usd ?? 0;

          t.cost_usd =
            (t.cost_usd ?? 0) +
            (completed.cost_usd >= before
              ? completed.cost_usd - before
              : completed.cost_usd);

          t.session_cost_usd = completed.cost_usd;
          c.store.save(t);
        }

        return event;
      });

      // The stored message replaces its draft.
      if (type === "agent.message") {
        c.drafts.clear(
          t.id,
          eventPayload(event, "agent.message")?.message_id ??
            event.presentation?.messageId,
        );
      }
    },
    emitOpaque: (type, data, occurredAt) => {
      c.store.eventOpaque(t, type, data, occurredAt);
    },
    session: (id, ref) => {
      if (t.session_id !== id || (ref && ref !== t.session_state_ref)) {
        delete t.session_state_ref;
        delete t.session_deletion_version;
      }

      t.session_id = id;
      if (ref) t.session_state_ref = ref;
      t.session_owner = c.sessionOwner(t.provider);
      c.store.save(t);
    },
    sessionOption: (key, value) => {
      t.provider_options = withSessionOption(t, key, value);
      c.store.save(t);
    },
    input: a.input.request,
  };
}
