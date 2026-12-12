import {
  McpServer,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";

import { SendRejectedError } from "../../../shared/tasks/conversation/send-errors.ts";
import { type Control } from "../../features/tasks/runtime/control.ts";
import { readHints, type AppHostAdapter } from "../host/host-adapter.ts";
import { panelTaskList, resolvePanelContext } from "../panel/panel-context.ts";
import { delegationPanel } from "../panel/panel.ts";
import { packageVersion } from "../service/runtime.ts";
import { productGlyphIcons } from "./product-glyph.ts";
import { observeTool } from "./tool-logging.ts";
import {
  definitions,
  toolError,
  toolRegistration,
  toolStructuredContent,
  withConversation,
  withoutPrivateTaskState,
} from "./tools.ts";

/** MCP errors carry the service message and any proof that a send was rejected. */
async function toolResult(
  run: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    return toolError(
      error instanceof Error ? error.message : String(error),
      error instanceof SendRejectedError,
    );
  }
}

export function mcp(
  c: Control,
  owner: string,
  host: AppHostAdapter,
  htmlPath: string,
  nativeHtmlPath = htmlPath,
) {
  const server = new McpServer(
    {
      name: "subagent-extension-for-codex",
      version: packageVersion,
      icons: productGlyphIcons,
    },
    {
      capabilities: { ...host.capabilities, tools: {} },
      instructions: host.instructions,
    },
  );

  host.register(server, c);
  // The host registers its own tools above, so these are the core tools only.
  const { id, defaultProvider } = host;
  const tools = definitions(c, owner, "parent", { id, defaultProvider });

  for (const [name, d] of Object.entries(tools)) {
    server.registerTool(
      name,
      toolRegistration(d, host),
      (args, ctx: ServerContext) =>
        toolResult(async () => {
          const hints = readHints(host, ctx.mcpReq._meta);

          const result = withoutPrivateTaskState(
            await observeTool(
              name,
              () =>
                d.run(
                  withConversation(d.conversation, args, hints),
                  hints.directory,
                ),
              d.readOnly === true,
            ),
          );

          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: toolStructuredContent(d, result),
          };
        }),
    );
  }

  const panel = delegationPanel(
    host.panel,
    nativeHtmlPath,
    (scope) => panelTaskList(c, owner, scope, "none"),
    (args) => resolvePanelContext(c, owner, args),
  );

  server.registerTool(panel.name, panel.tool, (args, ctx) =>
    toolResult(() =>
      panel.open(
        withConversation("panel", args, readHints(host, ctx.mcpReq._meta)),
      ),
    ),
  );

  server.registerResource(panel.title, panel.uri, panel.resource, panel.read);

  server.registerTool(panel.global.name, panel.global.tool, () =>
    toolResult(() => panel.global.open()),
  );

  return server;
}
