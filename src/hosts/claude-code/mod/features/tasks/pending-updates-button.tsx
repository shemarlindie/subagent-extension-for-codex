import { formatCount } from "../../../../../core/shared/text.ts";
import { pendingUpdates } from "../../../../../panel/features/tasks/pending-updates/pending-update-tracker.ts";
import { IconAction } from "../../ui/action.tsx";
import { view } from "../../ui/view.ts";

/**
 * The count of worker updates Claude hasn't seen, which opens them. As in the
 * Codex panel, it turns amber while a worker waits on an answer.
 */
export function PendingUpdatesButton() {
  const { controller, state } = view();
  const updates = pendingUpdates(state).flatMap((task) => task.updates);
  const count = updates.length;
  if (!count) return null;

  return (
    <IconAction
      id="pending-updates"
      icon="send"
      text={formatCount(count)}
      label={`${count} pending worker update${count === 1 ? "" : "s"}`}
      warning={updates.some((update) => update.kind === "request")}
      disabled={!state.connected || state.busy}
      onPress={() => controller.open({ kind: "pending-updates" })}
    />
  );
}
