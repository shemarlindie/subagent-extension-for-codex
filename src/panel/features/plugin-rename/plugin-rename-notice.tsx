import { flushSync } from "react-dom";

import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { openUpgradeGuide } from "./upgrade-guide.ts";

type PluginRenameNoticeProps = {
  dismissed: boolean;
  onDismiss: () => void;
};

/** Tells users that a renamed plugin replaces this one later. */
export function PluginRenameNotice({
  dismissed,
  onDismiss,
}: PluginRenameNoticeProps) {
  const controller = useController();
  const openGuide = () => openUpgradeGuide(controller);

  const dismiss = () => {
    flushSync(onDismiss);
    focusHeaderGuide();
  };

  return (
    <Presence show={!dismissed}>
      <div className="worker-readiness" role="status">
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
