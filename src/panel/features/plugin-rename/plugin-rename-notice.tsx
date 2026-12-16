import { flushSync } from "react-dom";

import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { openUpgradeGuide } from "./upgrade-guide.ts";

type PluginRenameNoticeProps = {
  dismissed: boolean;
  duplicate: boolean;
  onDismiss: () => void;
};

/**
 * Tells users that a renamed plugin replaces this one later, or, once both
 * are installed, which one to keep. The duplicate warning ignores a dismissal.
 */
export function PluginRenameNotice({
  dismissed,
  duplicate,
  onDismiss,
}: PluginRenameNoticeProps) {
  const controller = useController();
  const openGuide = () => openUpgradeGuide(controller);

  const dismiss = () => {
    flushSync(onDismiss);
    focusHeaderGuide();
  };

  return (
    <Presence show={duplicate || !dismissed}>
      <div className="worker-readiness" role="status">
        {duplicate ? (
          <Notice
            tone="warning"
            heading="Two versions of Subagent Platform are installed"
            message="Make sure Subagent Platform for Codex is enabled and shows your tasks, then uninstall Subagent Extension for Codex to avoid duplicate tools and conflicting services."
            actions={
              <Button variant="primary" onClick={openGuide}>
                How to uninstall
              </Button>
            }
          />
        ) : (
          <Notice
            tone="info"
            heading="This plugin is getting a new name"
            message="We’re moving to Subagent Platform for Codex. Keep using this plugin for now. Check GitHub to see when and how to switch."
            actions={
              <>
                <Button variant="text" onClick={dismiss}>
                  Dismiss
                </Button>
                <Button onClick={openGuide}>How to upgrade</Button>
              </>
            }
          />
        )}
      </div>
    </Presence>
  );
}

/** Moves focus to where the guide went: the header button, or the narrow panel's menu. */
function focusHeaderGuide() {
  const targets = document.querySelectorAll<HTMLElement>(
    "header [data-upgrade-guide], header .toolbar-menu",
  );

  [...targets].find((target) => target.checkVisibility())?.focus();
}
