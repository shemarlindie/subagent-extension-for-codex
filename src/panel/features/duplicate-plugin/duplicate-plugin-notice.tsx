import { useEffect, useState } from "react";

import type { PluginInstallCheck } from "../../../core/shared/panel/plugin-installs.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";

/** The guide's section on GitHub. Release notes link here too. */
const guideUrl =
  "https://github.com/shemarlindie/subagent-platform/blob/main/MIGRATING.md#switch-to-subagent-platform-for-codex";

/**
 * Warns when the host has the plugin installed under both its previous and
 * current ID, and links to the steps that remove the old one. Each connection
 * asks the host again.
 */
export function DuplicatePluginNotice() {
  const controller = useController();
  const connected = useSnapshot((state) => state.connected);
  const [duplicate, setDuplicate] = useState(false);

  useEffect(() => {
    if (!connected) return;

    controller
      .tool<PluginInstallCheck>("app_check_plugin_installs")
      .then((result) => setDuplicate(result.duplicate))
      // A failed check shows no warning.
      .catch(() => undefined);
  }, [connected, controller]);

  /** Opens the guide outside the panel, through the host when it can. */
  const openGuide = () => {
    const openLink = controller.transport.openLink?.bind(controller.transport);

    if (openLink) {
      controller.run(() => openLink(guideUrl));
    } else {
      window.open(guideUrl, "_blank", "noreferrer");
    }
  };

  return (
    <Presence show={duplicate}>
      <div className="worker-readiness" role="status">
        <Notice
          tone="warning"
          heading="Both versions of this extension are installed"
          message="Make sure Subagent Platform for Codex is enabled, then uninstall Subagent Extension for Codex. Your tasks and settings carry over."
          actions={
            <Button variant="primary" onClick={openGuide}>
              How to uninstall
            </Button>
          }
        />
      </div>
    </Presence>
  );
}
