import { useCallback } from "react";

import { useController } from "../../app/state/controller-context.tsx";
import type { TaskSessionState } from "../../app/state/session/session-state.ts";
import { useSessionState } from "../../app/state/session/use-session-state.ts";
import type { ListedChange } from "./types.ts";
import { markViewed } from "./viewed-files.ts";

const selectViewed = (state: TaskSessionState) => state.viewedChanges;

/** The task's viewed files, kept for the panel session, and how to mark one. */
export function useViewedFiles(task: string) {
  const controller = useController();
  const [viewed] = useSessionState("task", task, selectViewed);

  const setViewed = useCallback(
    (file: ListedChange, value: boolean) =>
      markViewed(controller, task, file, value),
    [controller, task],
  );

  return [viewed, setViewed] as const;
}
