// Answers the Claude Code mod from the panel's fixtures, as the plugin's MCP
// server answers its `panel_call` tool. No service or model runs.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { SendRejectedError } from "../../src/core/shared/tasks/conversation/send-errors.ts";
import { registerPanelCall } from "../../src/hosts/claude-code/service/panel-call.ts";

import "../../src/providers/register.ts";

import {
  closeFixtureService,
  fixtureServiceTool,
} from "../panel/fixture-service/service.ts";
import { FIXTURE_SERVICE_TOOLS } from "../panel/host/host-helpers.ts";
import { PREVIEW_THREAD } from "../panel/scenarios/scenario-context.ts";
import { previewTool } from "../panel/scenarios/tools.ts";

/** Fixture waits return at once, so they pause to keep the panel from spinning. */
const WAIT_PAUSE_MS = 400;

async function result(name: string, args: Record<string, unknown>) {
  if (FIXTURE_SERVICE_TOOLS.includes(name)) {
    return fixtureServiceTool(name, args);
  }

  if (name === "app_wait_for_updates") {
    await new Promise((resolve) => setTimeout(resolve, WAIT_PAUSE_MS));
  }

  // The session's own ID has no fixtures, so it stands for the fixture thread.
  const scoped =
    name === "get_panel_context" && args.conversation_id
      ? { ...args, conversation_id: PREVIEW_THREAD }
      : args;

  return previewTool(name, scoped, { successfulBudgetUpdates: true });
}

const server = new McpServer({ name: "subx", version: "0" });

registerPanelCall(server, async (name, args) => {
  try {
    return { result: await result(name, args) };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      ...(error instanceof SendRejectedError && {
        send_rejected: true as const,
      }),
    };
  }
});

await server.connect(new StdioServerTransport());

process.stdin.once("close", () => {
  closeFixtureService();
  process.exit(0);
});
