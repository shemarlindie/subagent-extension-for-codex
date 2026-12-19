// Answers the Claude Code mod from the panel's fixtures, as the plugin's MCP
// server answers its `panel_call` tool. No service or model runs.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { changedPreviews } from "../../src/core/service/features/tasks/conversation/task-previews.ts";
import type { ForwardTool } from "../../src/core/service/platform/server/stdio-proxy.ts";
import { SendRejectedError } from "../../src/core/shared/tasks/conversation/send-errors.ts";
import type { PanelTaskList } from "../../src/core/shared/tasks/task-list.ts";
import {
  taskPreview,
  type PreviewTarget,
} from "../../src/core/shared/tasks/task-previews.ts";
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
import {
  inspectToolArgs,
  inspectToolResult,
} from "../panel/host/inspect-tool.ts";
import { previewTasks } from "../panel/scenarios/fixtures.ts";
import { livePreview } from "../panel/scenarios/live-preview.ts";
import { previewPlanUsage } from "../panel/scenarios/plan-usage.ts";
import { PREVIEW_THREAD } from "../panel/scenarios/scenario-context.ts";

const {
  host = {},
  task,
  log,
  clock,
} = JSON.parse(process.env.MOD_CAPTURE ?? "{}") as {
  host?: Partial<Settings>;
  task?: string;
  log?: string;
  clock?: boolean;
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

/**
 * The desk's own actions. An answer leaves the request listed, as the service
 * does until the worker takes it, so the desk confirms it.
 */
function deskAction(name: string, args: Record<string, unknown>) {
  if (name === "app_submit_input") return {};
  if (name !== "app_trust_task_folder") return;
  const task = previewTasks.find(({ id }) => id === args.task_id);
  if (!task?.folder_trust_pending) throw new Error("No folder to trust");
  delete task.folder_trust_pending;

  return {
    folder_trust: {
      repository: task.repository,
      effective: "trusted",
      version: "fixture",
    },
  };
}

async function result(name: string, args: Record<string, unknown>) {
  const action = deskAction(name, args);
  if (action) return action;

  if (FIXTURE_SERVICE_TOOLS.includes(name)) {
    return fixtureServiceTool(name, args);
  }

  if (name === "app_wait_for_updates") {
    await new Promise((resolve) => setTimeout(resolve, WAIT_PAUSE_MS));
  }

  // Only the launch request selects a task. Later scope changes belong to the pane.
  if (name === "get_panel_context" && args.conversation_id) {
    if (opening && task) {
      args = { task_id: task };
    } else if (opening && host.launch === "global") {
      args = { conversation_id: null };
    } else {
      args = { ...args, conversation_id: host.threadId ?? PREVIEW_THREAD };
    }

    opening = false;
  }

  let data;

  if (clock && log) {
    const response = await fetch(log);

    const { elapsed, epoch } = (await response.json()) as {
      elapsed: number;
      epoch: number;
    };

    data = { ...livePreview(elapsed, epoch), tasks: previewTasks };
  }

  const fixtures = { ...options, ...edits, data };
  const result = fixtureResult(name, args, fixtures);

  // Claude Code shows the user's Claude plan itself, so the host gets Codex's.
  const view = (result as { view?: { plan_usage?: unknown } }).view;
  if (view) view.plan_usage = previewPlanUsage(options.planUsage, "codex");

  if (name !== "app_wait_for_updates" || !args.previews) return result;
  const { hash } = args.previews as PreviewTarget;
  const read = result as { revision: string };
  if (hash && args.after === read.revision) return read;

  const list = fixtureResult(
    "app_list_tasks",
    {
      conversation_id: host.threadId ?? PREVIEW_THREAD,
      read_completed: "all",
    },
    fixtures,
  ) as PanelTaskList;

  return {
    ...read,
    previews: changedPreviews(list.tasks.map(taskPreview), hash),
  };
}

const server = new McpServer({ name: "subx", version: "0" });

const forward: ForwardTool = async (name, args) => {
  const report = (extra: object) =>
    log &&
    fetch(log, {
      method: "POST",
      body: JSON.stringify({ name, args: inspectToolArgs(args), ...extra }),
    });

  let value;

  try {
    value = await result(name, args);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await report({ error: message });

    return {
      error: message,
      ...(error instanceof SendRejectedError && {
        send_rejected: true as const,
      }),
    };
  }

  if (host.slowAsyncReads) await delayFixtureRead(name);
  const change = fixtureProjectEdit(edits, name, value);
  if (change) edits = change;

  if (name !== "app_wait_for_updates") {
    await report({ edits: change, result: inspectToolResult(name, value) });
  }

  return { result: value };
};

registerPanelCall(server, forward);

await server.connect(new StdioServerTransport());

process.stdin.once("close", () => {
  closeFixtureService();
  process.exit(0);
});
