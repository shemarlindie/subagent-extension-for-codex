import type { Controller } from "../../app/state/controller.ts";

/** The guide's section on GitHub. The README and release notes link here too. */
const upgradeGuideUrl =
  "https://github.com/shemarlindie/subagent-extension-for-codex/blob/main/MIGRATING.md#switch-to-subagent-platform-for-codex";

/** Opens the guide outside the panel, through the host when it can. */
export function openUpgradeGuide(controller: Controller) {
  const openLink = controller.transport.openLink?.bind(controller.transport);

  if (openLink) {
    controller.run(() => openLink(upgradeGuideUrl));
  } else {
    window.open(upgradeGuideUrl, "_blank", "noreferrer");
  }
}
