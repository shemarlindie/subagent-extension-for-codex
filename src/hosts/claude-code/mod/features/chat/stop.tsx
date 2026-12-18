import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { stopTurn } from "../../../../../panel/features/tasks/chat/composer/send-draft.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { view } from "../../ui/view.ts";
import { currentTarget } from "./chat-timeline.ts";

/** Stops the running turn. The user steers the worker through Claude Code. */
export function Stop({ task }: { task: Task }) {
  const { controller, host, state } = view();
  if (composerMode(task) === "idle") return null;
  const session = controller.session.get("task", task.id);
  const chat = state.chat?.task === task.id ? state.chat : undefined;

  return (
    <Action
      id="task-stop"
      label={session.composerStopping ? "Stopping…" : "Stop"}
      quiet
      disabled={
        !chat ||
        state.busy ||
        !state.connected ||
        Boolean(session.composerStopping)
      }
      onPress={async () => {
        const current = currentTarget(task, true);
        if (!current) return;
        const stopping = stopTurn(controller, current);
        host.redraw();
        await stopping;
        host.redraw();
      }}
    />
  );
}
