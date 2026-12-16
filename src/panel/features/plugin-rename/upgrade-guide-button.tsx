import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { openUpgradeGuide } from "./upgrade-guide.ts";

/** Keeps the upgrade guide in the header once the rename notice is dismissed. */
export function UpgradeGuideButton() {
  const controller = useController();

  return (
    <Button
      variant="ghost"
      className="toolbar-inline"
      data-upgrade-guide
      onClick={() => openUpgradeGuide(controller)}
    >
      How to upgrade
    </Button>
  );
}
