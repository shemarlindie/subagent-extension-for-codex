import { pathToFileURL } from "node:url";

import type { HostAdapter } from "../../../core/service/platform/host/host-adapter.ts";
import { serverInstructions } from "../../../core/service/platform/host/instructions.ts";

/**
 * Claude Code: hints from the session that started the proxy. The mod draws the
 * panel.
 */
export const claudeCodeHost: HostAdapter = {
  id: "claude-code",
  defaultProvider: "codex",
  capabilities: {},
  instructions: serverInstructions(
    "Delegate work to Codex without leaving Claude Code.",
    "The user opens the Delegated Work panel with /delegated-work.",
  ),
  hints(meta) {
    const directory = process.env.CLAUDE_PROJECT_DIR;

    // Claude Code sets the session ID when it starts the server, so it stays
    // at the first session after /clear or /resume. Calls carry the current
    // one only when a server flag is on, so the mod also adds it to the
    // arguments of the tools that take a conversation.
    const session =
      meta?.["claudecode/sessionId"] ?? process.env.CLAUDE_CODE_SESSION_ID;

    return {
      ...(directory ? { directory: pathToFileURL(directory).href } : {}),
      ...(typeof session === "string" ? { conversation: session } : {}),
    };
  },
  tools: () => ({}),
  register: () => {},
};
