import { useSnapshot } from "../../../app/state/controller-context.tsx";
import { useSessionState } from "../../../app/state/session/use-session-state.ts";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { draftTitle, newTaskSessionId } from "./new-task-values.ts";

/** The task list's placeholder for the task being composed. */
export function NewTaskRow() {
  const conversation = useSnapshot((state) => state.conversation);

  const [title] = useSessionState(
    "newTask",
    newTaskSessionId(conversation),
    (session) => draftTitle(session.draft.description),
  );

  const focusComposer = () =>
    document.getElementById("new-task-message")?.focus();

  const state = title ? "Draft" : "Not started";

  return (
    <button
      className="row row-new-task"
      data-task="new"
      aria-current={true}
      onClick={focusComposer}
    >
      <span className="row-title">{title || "New task"}</span>
      <span className="row-worker" title={state}>
        <Icon name="pencil-simple" size={10} className="row-worker-icon" />
        <span className="visually-hidden">{state}</span>
      </span>
    </button>
  );
}
