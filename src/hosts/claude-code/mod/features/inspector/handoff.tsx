import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";

/** Opens the complete task handoff as an editable draft. */
export function Handoff({ task }: { task: Task }) {
  const { controller, state } = view();

  return (
    <NavRow
      id="task-handoff"
      label="Bring to Claude Code"
      icon="send"
      disabled={state.busy}
      onPress={() => controller.open({ kind: "handoff", task })}
    />
  );
}
