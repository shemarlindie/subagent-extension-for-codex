import { useState } from "react";

import {
  saveStrings,
  storedStrings,
} from "../../shared/utils/stored-strings.ts";

const STORAGE_KEY = "dw_dismissed_app_notices";
const NOTICE = "plugin-rename";

/** The rename notice's state. Browser storage keeps a dismissal across reloads. */
export function usePluginRename() {
  const [dismissed, setDismissed] = useState(() =>
    storedStrings(STORAGE_KEY).has(NOTICE),
  );

  const dismiss = () => {
    setDismissed(true);
    saveStrings(STORAGE_KEY, new Set(storedStrings(STORAGE_KEY)).add(NOTICE));
  };

  return { dismissed, dismiss };
}
