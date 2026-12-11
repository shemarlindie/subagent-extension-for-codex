import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import {
  runStdioProxy,
  type ProxyToolCall,
  type ServiceToolCall,
} from "../../../core/service/platform/server/stdio-proxy.ts";
import { toolError } from "../../../core/service/platform/server/tools.ts";

import "../../../providers/register.ts";

import { claudeCodeHost, followSession } from "./host.ts";

/**
 * The longest reply, in characters. Claude Code turns a longer reply into an
 * error unless the tool raises its limit, and drops the connection past about
 * 16 MB. Pane replies are paged and rarely pass 2 MB.
 */
const MAX_REPLY_CHARS = 10_000_000;

/** A call from a mod: Claude Code gives its tool use ID this prefix. */
const fromMod = (meta: Record<string, unknown> | undefined) =>
  String(meta?.["claudecode/toolUseId"]).startsWith("toolu_plugin_");

/** The reply as JSON text, since `$.mcp.call` drops `_meta`. */
function reply(body: Record<string, unknown>): CallToolResult {
  const text = JSON.stringify(body);

  // A longer reply would fail in Claude Code, so it fails here with a reason.
  if (text.length > MAX_REPLY_CHARS) {
    return reply({ error: "The reply is too large for the pane." });
  }

  return { content: [{ type: "text", text }] };
}

/**
 * Registers the tool the Delegated Work pane reaches the service through. The
 * mod hides it from Claude, and it refuses any call that isn't a mod's, for
 * sessions where mods are off. It runs tools with the user's authority, as the
 * pane is the user's.
 */
function extendWithPanel(
  server: McpServer,
  _serviceTool: ServiceToolCall,
  proxyTool: ProxyToolCall,
) {
  server.registerTool(
    "panel_call",
    {
      description:
        "For the Delegated Work pane's own use. Claude can't call it.",
      inputSchema: z.object({
        name: z.string(),
        args: z.record(z.string(), z.unknown()).default({}),
      }),
      _meta: { "anthropic/maxResultSizeChars": MAX_REPLY_CHARS },
    },
    async ({ name, args }, extra) => {
      if (!fromMod(extra._meta)) {
        return toolError("Only the Delegated Work pane can call this tool.");
      }

      // `/clear` and `/resume` switch sessions, and hints follow the new one.
      if (name === "follow_session") {
        followSession(String(args.session_id));

        return reply({ result: null });
      }

      try {
        const answer = await proxyTool(name, args, extra._meta);

        return reply(
          answer.ok
            ? { result: answer.result }
            : {
                error: answer.error,
                ...(answer.sendRejected && { send_rejected: true }),
              },
        );
      } catch (error) {
        return reply({
          error: `Subagent extension service unavailable: ${String(error)}`,
        });
      }
    },
  );

  return Promise.resolve([]);
}

await runStdioProxy({
  host: claudeCodeHost,
  name: "subx",
  extend: extendWithPanel,
});
