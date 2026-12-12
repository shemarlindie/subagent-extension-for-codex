import {
  saveStrings,
  storedStrings,
} from "../../../../../panel/shared/utils/stored-strings.ts";
import { view } from "../../ui/view.ts";

/** Whether the user dismissed this task's notice in any session. */
export const noticeDismissed = (key: string, taskId: string) =>
  storedStrings(key, view().storage).has(taskId);

export function dismissNotice(key: string, taskId: string) {
  const { storage, host } = view();
  saveStrings(key, storedStrings(key, storage).add(taskId), storage);
  host.redraw();
}
