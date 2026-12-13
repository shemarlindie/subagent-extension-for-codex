// Answers the Claude Code mod from the panel's fixtures, as the plugin's MCP
// server answers its `panel_call` tool. No service or model runs.
import { appendFileSync } from "node:fs";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { SendRejectedError } from "../../src/core/shared/tasks/conversation/send-errors.ts";
import { registerPanelCall } from "../../src/hosts/claude-code/service/panel-call.ts";

import "../../src/providers/register.ts";

import {
  closeFixtureService,
  fixtureServiceTool,
} from "../panel/fixture-service/service.ts";
import {
  delayFixtureRead,
  FIXTURE_SERVICE_TOOLS,
  fixtureOptions,
  fixtureProjectEdit,
  fixtureResult,
  type ProjectEdits,
  type Settings,
} from "../panel/host/host-helpers.ts";
import { PREVIEW_THREAD } from "../panel/scenarios/scenario-context.ts";

const {
  host = {},
  task,
  log,
} = JSON.parse(process.env.MOD_CAPTURE ?? "{}") as {
  host?: Partial<Settings>;
  task?: string;
  log?: string;
};

const options = fixtureOptions({ successfulBudgetUpdates: true, ...host });
let edits: ProjectEdits = {
  addedProjects: host.addedProjects ?? [],
  removedProjects: host.removedProjects,
  projectNames: host.projectNames,
};
let opening = true;

/** Fixture waits return at once, so they pause to keep the panel from spinning. */
const WAIT_PAUSE_MS = 400;

async function result(name: string, args: Record<string, unknown>) {
  if (FIXTURE_SERVICE_TOOLS.includes(name)) {
    return fixtureServiceTool(name, args);
  }

  if (name === "app_wait_for_updates") {
    await new Promise((resolve) => setTimeout(resolve, WAIT_PAUSE_MS));
  }

  // Only the launch request selects a task. Later scope changes belong to the pane.
  if (name === "get_panel_context" && args.conversation_id) {
    args =
      opening && task
        ? { task_id: task }
        : { ...args, conversation_id: host.threadId ?? PREVIEW_THREAD };

    opening = false;
  }

  return fixtureResult(name, args, { ...options, ...edits });
}

const server = new McpServer({ name: "subx", version: "0" });

registerPanelCall(server, async (name, args) => {
  try {
    if (log) appendFileSync(log, JSON.stringify({ name, args }) + "\n");
    const value = await result(name, args);
    if (host.slowAsyncReads) await delayFixtureRead(name);
    edits = fixtureProjectEdit(edits, name, value) ?? edits;

    return { result: value };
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
