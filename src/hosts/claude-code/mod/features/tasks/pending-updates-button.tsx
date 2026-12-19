import { pendingUpdates } from "../../../../../panel/features/tasks/pending-updates/pending-update-tracker.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { isRoomy, view } from "../../ui/view.ts";

/** How many worker updates Claude hasn't seen. */
export const pendingUpdateCount = () =>
  pendingUpdates(view().state).flatMap((task) => task.updates).length;

/** The count of worker updates Claude hasn't seen, which opens them. */
export function PendingUpdatesButton() {
  const { controller, state } = view();
  const count = pendingUpdateCount();
  if (!count) return null;

  const button = {
    id: "pending-updates",
    label: `${count} ${count === 1 ? "update" : "updates"}`,
    disabled: !state.connected || state.busy,
    onPress: () => controller.open({ kind: "pending-updates" }),
  };

  // A narrow pane shows the count by a picture, as the Codex panel does.
  return isRoomy() ? (
    <Action {...button} />
  ) : (
    <IconAction {...button} icon="send" text={String(count)} />
  );
}
