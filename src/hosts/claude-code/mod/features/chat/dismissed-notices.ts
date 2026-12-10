import { view } from "../../ui/view.ts";

/** The task IDs whose notice the user dismissed, kept across sessions. */
function dismissed(key: string): string[] {
  const saved = view().storage.getItem(key);

  return saved ? (JSON.parse(saved) as string[]) : [];
}

export const noticeDismissed = (key: string, taskId: string) =>
  dismissed(key).includes(taskId);

export function dismissNotice(key: string, taskId: string) {
  const { storage, host } = view();
  storage.setItem(key, JSON.stringify([...dismissed(key), taskId]));
  host.redraw();
}
