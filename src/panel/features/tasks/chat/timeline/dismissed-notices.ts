import { useState } from "react";

import {
  saveStrings,
  storedStrings,
} from "../../../../shared/utils/stored-strings.ts";

const STORAGE_KEY = "dw_dismissed_workspace_notices";

/**
 * The tasks whose notice the viewer dismissed. Browser storage keeps
 * them across reloads, since this is only a viewing preference.
 */
export function useDismissedNotices(key = STORAGE_KEY) {
  const [dismissed, setDismissed] = useState(() => storedStrings(key));

  const dismiss = (taskId: string) => {
    const next = new Set(dismissed).add(taskId);
    setDismissed(next);
    saveStrings(key, next);
  };

  return [dismissed, dismiss] as const;
}
