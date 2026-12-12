import { pathToFileURL } from "node:url";

import type { HostAdapter } from "../../../core/service/platform/host/host-adapter.ts";
import { serverInstructions } from "../../../core/service/platform/host/instructions.ts";

const panelTool = "open_delegated_work";

/**
 * Claude Code: hints from the session that started the proxy, and the panel
 * where the client renders MCP Apps.
 */
export const claudeCodeHost: HostAdapter = {
  id: "claude-code",
  name: "Claude Code",
  pluginName: "Subagent Platform",
  defaultProvider: "codex",
  capabilities: {},
  instructions: serverInstructions(
    panelTool,
    "Delegate work to Codex without leaving Claude Code.",
  ),
  hints(meta) {
    const directory = process.env.CLAUDE_PROJECT_DIR;

    // Claude Code sets the session ID when it starts the server, so it stays
    // at the first session after /clear or /resume. Calls carry the current
    // one only when a server flag is on.
    const session =
      meta?.["claudecode/sessionId"] ?? process.env.CLAUDE_CODE_SESSION_ID;

    return {
      ...(directory ? { directory: pathToFileURL(directory).href } : {}),
      ...(typeof session === "string" ? { conversation: session } : {}),
    };
  },
  panel: {
    name: panelTool,
    globalName: "app_open_delegated_work_global",
    // Bump the URI when the panel's tool calls change, to invalidate host
    // caches.
    uri: "ui://subagent-platform/app-v1",
    toolMeta: {},
    globalToolMeta: {},
    resourceMeta: {},
    taskToolMeta: {},
    consoleFallback: true,
  },
  tools: () => ({}),
  register: () => {},
};
