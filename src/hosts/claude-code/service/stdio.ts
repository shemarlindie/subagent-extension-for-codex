import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { runStdioProxy } from "../../../core/service/platform/server/stdio-proxy.ts";

import "../../../providers/register.ts";

import { claudeCodeHost, followSession } from "./host.ts";

/** Registers the tool the mod calls on a session switch and hides from Claude. */
function extendWithSession(server: McpServer) {
  server.registerTool(
    "follow_session",
    {
      description:
        "For the plugin's own use after /clear or /resume. Never call it.",
      inputSchema: z.object({ session_id: z.string() }),
    },
    ({ session_id }) => {
      followSession(session_id);

      return { content: [] };
    },
  );

  return Promise.resolve([]);
}

await runStdioProxy({
  host: claudeCodeHost,
  name: "subx",
  extend: extendWithSession,
});
