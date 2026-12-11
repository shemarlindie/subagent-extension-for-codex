import { pathToFileURL } from "node:url";

import type { HostAdapter } from "../../../core/service/platform/host/host-adapter.ts";
import { serverInstructions } from "../../../core/service/platform/host/instructions.ts";

let switchedSession: string | undefined;

/** Moves hints to the session that `/clear` or `/resume` opened. */
export function followSession(id: string) {
  switchedSession = id;
}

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
    "Call open_panel when the user asks to see the Delegated Work panel or a task in it. They can also open it with /delegated-work.",
  ),
  hints(meta) {
    const directory = process.env.CLAUDE_PROJECT_DIR;

    // Claude Code sets the session ID when it starts the server, and calls
    // carry the current one only when a server flag is on. The mod reports
    // each later switch.
    const session =
      meta?.["claudecode/sessionId"] ??
      switchedSession ??
      process.env.CLAUDE_CODE_SESSION_ID;

    return {
      ...(directory ? { directory: pathToFileURL(directory).href } : {}),
      ...(typeof session === "string" ? { conversation: session } : {}),
    };
  },
  tools: () => ({}),
  register: () => {},
};
