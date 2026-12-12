import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import type { ForwardTool } from "../../../core/service/platform/server/stdio-proxy.ts";
import { toolError } from "../../../core/service/platform/server/tools.ts";
import type { ToolReply } from "../../../core/shared/panel/tool-reply.ts";
import { setSessionHint } from "./host.ts";

const MAX_PANEL_REPLY_CHARS = 10_000_000;
// Reserve 1 MiB of the host's 16 MiB stdio limit for JSON-RPC framing.
const MAX_PANEL_REPLY_BYTES = 15 * 1024 * 1024;

const sessionHint = z.strictObject({
  session_id: z.string().trim().min(1).max(256),
});

/** A call from a mod: Claude Code gives its tool use ID this prefix. */
const fromMod = (meta: Record<string, unknown> | undefined) =>
  String(meta?.["claudecode/toolUseId"]).startsWith("toolu_plugin_");

/** The reply as JSON text, since `$.mcp.call` drops `_meta`. */
function reply(body: ToolReply): CallToolResult {
  const text = JSON.stringify(body);
  const result = { content: [{ type: "text" as const, text }] };

  // The outer message escapes JSON a second time. Count its bytes on the wire.
  if (
    text.length > MAX_PANEL_REPLY_CHARS ||
    Buffer.byteLength(JSON.stringify(result)) > MAX_PANEL_REPLY_BYTES
  ) {
    return toolError("The reply is too large for the pane.");
  }

  return result;
}

/** Registers the pane's private route to service tools, including user actions. */
export function registerPanelCall(server: McpServer, forwardTool: ForwardTool) {
  server.registerTool(
    "panel_call",
    {
      description:
        "For the Delegated Work pane's own use. Claude can't call it.",
      inputSchema: z.strictObject({
        name: z.string(),
        args: z.record(z.string(), z.unknown()).default({}),
      }),
      _meta: { "anthropic/maxResultSizeChars": MAX_PANEL_REPLY_CHARS },
    },
    async ({ name, args }, extra) => {
      if (!fromMod(extra._meta)) {
        return toolError("Only the Delegated Work pane can call this tool.");
      }

      // `/clear` and `/resume` switch sessions, and hints follow the new one.
      if (name === "set_session_hint") {
        const parsed = sessionHint.safeParse(args);
        if (!parsed.success) return reply({ error: "Invalid session ID." });

        setSessionHint(parsed.data.session_id);

        return reply({ result: null });
      }

      return reply(await forwardTool(name, args, extra._meta));
    },
  );
}
