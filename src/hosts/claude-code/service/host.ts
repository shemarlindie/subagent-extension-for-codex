import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

import type { HostAdapter } from "../../../core/service/platform/host/host-adapter.ts";
import { serverInstructions } from "../../../core/service/platform/host/instructions.ts";

let sessionHint: string | undefined;

/** Moves hints to the session that `/clear` or `/resume` opened. */
export function setSessionHint(id: string) {
  sessionHint = id;
}

/**
 * Claude Code: hints from the session that started the proxy. The mod draws the
 * panel.
 */
export const claudeCodeHost: HostAdapter = {
  id: "claude-code",
  defaultProvider: "codex",
  // Claude Code shows the user's Claude plan itself.
  planUsageProvider: "codex",
  sessionProject: true,
  capabilities: {},
  instructions: serverInstructions(
    "Delegate work to Codex without leaving Claude Code.",
    "Call open_panel when the user asks to see the Delegated Work panel or a task in it. They can also open it with /delegated-work.",
    "start_task uses the project Claude Code runs in and approves it. Omit repository unless the user names a folder inside it. Never guess a path.",
  ),
  hints(meta) {
    const directory = process.env.CLAUDE_PROJECT_DIR;

    // Claude Code sets the session ID when it starts the server, and calls
    // carry the current one only when a server flag is on. The mod reports
    // each later switch.
    const session =
      meta?.["claudecode/sessionId"] ??
      sessionHint ??
      process.env.CLAUDE_CODE_SESSION_ID;

    return {
      ...(directory && isAbsolute(directory)
        ? { directory: pathToFileURL(directory).href }
        : {}),
      ...(typeof session === "string" ? { conversation: session } : {}),
    };
  },
};
