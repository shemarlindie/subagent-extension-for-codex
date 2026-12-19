import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { view } from "../../ui/view.ts";

/** What the desk says once the user answers, until the user leaves the task. */
const ANSWERED = "preview:answered";

type Answered = { id: string; text: string };

/** Records the answer, so the desk confirms it in place of the form. */
export function holdAnswer({ id }: { id: string }, text: string) {
  view().local.hold(ANSWERED, { id, text } satisfies Answered);
}

export const answeredText = () => view().local.get<Answered>(ANSWERED);

/** Whether the service still lists a request the user already answered. */
export function answeredRequest(task: Task) {
  const answered = answeredText();

  return Boolean(answered && task.pending_input?.id === answered.id);
}
