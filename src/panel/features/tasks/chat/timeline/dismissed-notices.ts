import { useState } from "react";

import {
  saveStrings,
  storedStrings,
} from "../../../../shared/utils/stored-strings.ts";
import { FALLBACK_NOTICES } from "../notice-keys.ts";

/**
 * The tasks whose notice the viewer dismissed. Browser storage keeps
 * them across reloads, since this is only a viewing preference.
 */
export function useDismissedNotices(key = FALLBACK_NOTICES) {
  const [dismissed, setDismissed] = useState(() => storedStrings(key));

  const dismiss = (taskId: string) => {
    const next = new Set(dismissed).add(taskId);
    setDismissed(next);
    saveStrings(key, next);
  };

  return [dismissed, dismiss] as const;
}
