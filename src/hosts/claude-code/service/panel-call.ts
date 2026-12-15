import { createHash, timingSafeEqual } from "node:crypto";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { browseFiles } from "../../../core/service/features/projects/project-picker.ts";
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
export function registerPanelCall(
  server: McpServer,
  forwardTool: ForwardTool,
  pickFiles: () => Promise<string[]> = browseFiles,
) {
  const verifier = process.env.SUBX_PANE_VERIFIER;
  if (!verifier || !/^[a-f0-9]{64}$/.test(verifier)) return;
  const expected = Buffer.from(verifier, "hex");

  server.registerTool(
    "panel_call",
    {
      description:
        "For the Delegated Work pane's own use. Claude can't call it.",
      inputSchema: z.strictObject({
        key: z.string().length(36),
        name: z.string(),
        args: z.record(z.string(), z.unknown()).default({}),
      }),
      _meta: { "anthropic/maxResultSizeChars": MAX_PANEL_REPLY_CHARS },
    },
    async ({ key, name, args }, extra) => {
      const actual = createHash("sha256").update(key).digest();

      if (!timingSafeEqual(actual, expected)) {
        return toolError("Only the Delegated Work pane can call this tool.");
      }

      // Keep the picker on the session's machine, even with a remote service.
      if (name === "browse_files") {
        try {
          return reply({ result: await pickFiles() });
        } catch (error) {
          return reply({
            error:
              error instanceof Error ? error.message : "File selection failed.",
          });
        }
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
