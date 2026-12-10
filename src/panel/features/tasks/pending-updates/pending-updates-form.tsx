import { useState, type SubmitEvent } from "react";

import { parentHost } from "../../../app/parent-host.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { dialogStale } from "../../../app/state/scope-reconciliation.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Checkbox } from "../../../shared/components/checkbox/checkbox.tsx";
import { defineDialog } from "../../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../../shared/forms/form-footer.tsx";
import { formatOutcomeTimestamp } from "../chat/timeline/outcome-timestamp.ts";
import {
  PENDING_UPDATE_FIELDS,
  pendingUpdates,
} from "./pending-update-tracker.ts";
import {
  pendingUpdatesMessage,
  UPDATE_LABELS,
} from "./pending-updates-message.ts";

/**
 * Lists the pending updates by task, all checked at first. Sending asks Codex
 * to read the checked ones, which keeps them counted until it does. Mark seen
 * stops counting them without telling Codex.
 */
function PendingUpdatesForm() {
  const controller = useController();
  const pendingState = useSnapshot(PENDING_UPDATE_FIELDS);

  const { busy, host, stale } = useSnapshot(["busy", "host"], (state) => ({
    stale: dialogStale(state),
  }));

  // Tracks unchecked updates, so updates arriving while open start checked.
  const [unchecked, setUnchecked] = useState<ReadonlySet<number>>(new Set());

  const tasks = pendingUpdates(pendingState);

  const selected = tasks
    .map((task) => ({
      ...task,
      updates: task.updates.filter((u) => !unchecked.has(u.event_id)),
    }))
    .filter((task) => task.updates.length);

  const ids = selected.flatMap((task) => task.updates.map((u) => u.event_id));
  const disabled = busy || stale || !ids.length;

  const check = (eventIds: number[], checked: boolean) =>
    setUnchecked((previous) => {
      const next = new Set(previous);

      for (const id of eventIds) {
        if (checked) next.delete(id);
        else next.add(id);
      }

      return next;
    });

  const send = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    void controller.submit(async () => {
      await controller.transport.send?.(pendingUpdatesMessage(selected));
    });
  };

  const markSeen = () =>
    void controller.submit(() => controller.pendingUpdates.markSeen(ids));

  return (
    <form className="pending-updates-form" onSubmit={send}>
      <p className="form-note">
        {parentHost.name} normally picks these up while it checks for updates.
        Send them if {parentHost.name} has gone idle or stopped checking. If
        {parentHost.name} is in the middle of a turn, the message waits until
        that turn ends.
      </p>
      {tasks.length ? (
        <ul className="pending-update-tasks" aria-label="Pending updates">
          {tasks.map((task) => {
            const taskIds = task.updates.map((u) => u.event_id);
            const count = taskIds.filter((id) => !unchecked.has(id)).length;
            // The task checkbox alone selects a task's only update.
            const single = taskIds.length === 1;

            return (
              <li key={task.task_id} data-task={task.task_id}>
                <label className="pending-update-task">
                  <Checkbox
                    checked={count === taskIds.length}
                    indeterminate={count > 0 && count < taskIds.length}
                    disabled={busy}
                    onCheckedChange={(value) => check(taskIds, value)}
                  />
                  <span className="text-ellipsis">{task.title}</span>
                  <span className="pending-update-count">
                    {task.updates.length}
                  </span>
                </label>
                <ul className="pending-updates">
                  {task.updates.map((update) => (
                    <li key={update.event_id}>
                      <label className="pending-update">
                        {!single && (
                          <Checkbox
                            checked={!unchecked.has(update.event_id)}
                            disabled={busy}
                            onCheckedChange={(value) =>
                              check([update.event_id], value)
                            }
                          />
                        )}
                        <span
                          className="pending-update-tag"
                          data-kind={update.kind}
                        >
                          {UPDATE_LABELS[update.kind]}
                        </span>
                        <span className="pending-update-text text-ellipsis">
                          {update.text}
                        </span>
                        <time dateTime={update.timestamp}>
                          {formatOutcomeTimestamp(update.timestamp, host)}
                        </time>
                      </label>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="help empty-state">
          {parentHost.name} has seen every update.
        </p>
      )}
      <FormFooter
        label={`Send to ${parentHost.name}`}
        dismissLabel="Close"
        disabled={!ids.length || !host.canSend}
      >
        <Button id="mark-seen" disabled={disabled} onClick={markSeen}>
          Mark seen
        </Button>
      </FormFooter>
    </form>
  );
}

export const pendingUpdatesDialog = defineDialog<"pending-updates">({
  title: () => "Send pending worker updates",
  render: () => <PendingUpdatesForm />,
  restoreFocus: () => document.getElementById("pending-updates"),
});
