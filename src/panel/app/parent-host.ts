import type { PanelHost } from "../../core/shared/panel/panel-host.ts";

type PageGlobals = typeof globalThis & { SUBAGENT_PLATFORM_HOST?: unknown };

/** The page outside a service, in the dev server and tests, names Codex. */
const defaultHost: PanelHost = {
  id: "codex",
  name: "Codex",
  plugin: "Subagent Extension for Codex",
  panelTool: "open_subagent_extension_for_codex",
};

function isPanelHost(value: unknown): value is PanelHost {
  if (!value || typeof value !== "object") return false;
  const host = value as Record<string, unknown>;

  return ["id", "name", "plugin", "panelTool"].every(
    (key) => typeof host[key] === "string",
  );
}

/** Reads the host the service wrote into the page. */
function readParentHost(): PanelHost {
  // The page's global, which tests in Node lack.
  const host = (globalThis as PageGlobals).SUBAGENT_PLATFORM_HOST;

  return isPanelHost(host) ? host : defaultHost;
}

/** The host whose chat delegates to the panel's workers. */
export const parentHost = readParentHost();
