import { useEffect, useRef, useState } from "react";

import type { PluginInstallCheck } from "../../../core/shared/panel/plugin-installs.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import {
  saveStrings,
  storedStrings,
} from "../../shared/utils/stored-strings.ts";

const STORAGE_KEY = "dw_dismissed_app_notices";
const NOTICE = "plugin-rename";

/**
 * The rename notice's state. Browser storage keeps a dismissal across
 * reloads. Each panel load asks the host once whether both plugin IDs are
 * installed, and finds none until it answers. The notice shows at once so the
 * page doesn't shift after load.
 */
export function usePluginRename() {
  const controller = useController();
  const connected = useSnapshot((state) => state.connected);

  const [dismissed, setDismissed] = useState(() =>
    storedStrings(STORAGE_KEY).has(NOTICE),
  );

  const [duplicate, setDuplicate] = useState(false);
  const checked = useRef(false);

  useEffect(() => {
    if (!connected || checked.current) return;
    checked.current = true;

    controller
      .tool<PluginInstallCheck>("app_check_plugin_installs")
      .then((result) => setDuplicate(result.duplicate))
      // The advance notice stays when the check fails.
      .catch(() => undefined);
  }, [connected, controller]);

  const dismiss = () => {
    setDismissed(true);
    saveStrings(STORAGE_KEY, new Set(storedStrings(STORAGE_KEY)).add(NOTICE));
  };

  return { dismissed, duplicate, dismiss };
}
