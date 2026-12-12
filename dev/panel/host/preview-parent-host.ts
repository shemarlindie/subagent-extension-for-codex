// The dev panel has no service to name its host, so it names Codex. With
// ?parent=claude-code it names Claude Code, as the Claude Code plugin's service
// would. It runs before the panel reads the host.
import type { PanelHost } from "../../../src/core/shared/panel/panel-host.ts";

if (new URLSearchParams(location.search).get("parent") === "claude-code") {
  (
    window as Window & { SUBAGENT_PLATFORM_HOST?: PanelHost }
  ).SUBAGENT_PLATFORM_HOST = {
    id: "claude-code",
    name: "Claude Code",
    plugin: "Subagent Platform",
    panelTool: "open_delegated_work",
  };
}
