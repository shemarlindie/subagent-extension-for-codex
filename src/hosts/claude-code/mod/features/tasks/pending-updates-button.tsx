import { pendingUpdates } from "../../../../../panel/features/tasks/pending-updates/pending-update-tracker.ts";
import { Action } from "../../ui/action.tsx";
import { view } from "../../ui/view.ts";

/** The count of worker updates Claude hasn't seen, which opens them. */
export function PendingUpdatesButton() {
  const { controller, state } = view();
  const count = pendingUpdates(state).flatMap((task) => task.updates).length;
  if (!count) return null;

  return (
    <Action
      id="pending-updates"
      label={`${count} pending ${count === 1 ? "update" : "updates"}`}
      disabled={!state.connected || state.busy}
      onPress={() => controller.open({ kind: "pending-updates" })}
    />
  );
}
