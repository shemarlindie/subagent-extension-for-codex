import type { Engine } from "claude-code";

import {
  unwrapToolReply,
  type ToolReply,
} from "../../../core/shared/panel/tool-reply.ts";

/** The plugin's MCP server, as Claude Code lists it. */
const MCP_SERVER = "plugin:subagent-platform:subx";

/** Calls the pane's private tool and handles both MCP and service failures. */
export async function callPanelTool(
  $: Pick<Engine, "mcp">,
  name: string,
  args: Record<string, unknown>,
) {
  const { isError, content } = await $.mcp.call(MCP_SERVER, "panel_call", {
    name,
    args,
  });

  const text = content.map((block) => block.text ?? "").join("");
  if (isError) throw new Error(text || "Could not reach the service.");

  return unwrapToolReply(JSON.parse(text) as ToolReply);
}
