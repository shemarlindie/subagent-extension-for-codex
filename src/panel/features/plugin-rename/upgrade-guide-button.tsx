import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { openUpgradeGuide } from "./upgrade-guide.ts";

/**
 * Keeps the upgrade guide in the header once the rename notice is dismissed.
 * Narrow panels swap the text for an upgrade icon.
 */
export function UpgradeGuideButton() {
  const controller = useController();

  return (
    <TooltipWrapper
      label="How to upgrade to Subagent Platform for Codex"
      triggerLabel="How to upgrade"
    >
      <Button
        id="upgrade-guide"
        variant="ghost"
        onClick={() => openUpgradeGuide(controller)}
      >
        <span className="upgrade-guide-text">
          How to upgrade
          <Icon name="arrow-up-right" size={8} />
        </span>
        <span className="upgrade-guide-icon">
          <Icon name="arrow-up-circle" size={14} />
        </span>
      </Button>
    </TooltipWrapper>
  );
}
