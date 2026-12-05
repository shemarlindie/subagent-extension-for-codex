import {
  createSdkMcpServer,
  tool,
  type HookCallback,
} from "@anthropic-ai/claude-agent-sdk";

import {
  numberedPlan,
  reportingPrompt,
} from "../../../../core/service/features/providers/reporting/prompt.ts";
import { reportingTools } from "../../../../core/service/features/providers/reporting/worker-tools.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { pinnedPlan } from "../../../../core/shared/tasks/plan.ts";
import { WORKER_SERVER, workerTool } from "./worker-tool-names.ts";

export const workerToolsPrompt = reportingPrompt(workerTool);

/**
 * A SessionStart hook that hands an open plan back to the worker after a
 * compaction drops its update_plan calls. A plan lasts one turn, so a turn's
 * new or resumed session never needs it.
 */
export function planReminder(c: RunContext): HookCallback {
  return async (input) => {
    const plan = pinnedPlan(c.task.plan);

    if (
      input.hook_event_name !== "SessionStart" ||
      input.source !== "compact" ||
      !plan
    ) {
      return {};
    }

    return {
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: [
          "Your plan for this task, as the user's panel shows it:",
          numberedPlan(plan.steps),
          `Keep it current with \`${workerTool("update_plan")}\`: advance as steps finish, use done and start if you're past the step in progress, or send a new list if the work changed.`,
        ].join("\n"),
      },
    };
  };
}

/**
 * The worker-facing MCP server for one turn, keyed by its name. It's separate
 * from the one Codex uses. Handlers act on the turn's task, so tools need no
 * task argument. Each tool changes nothing in the workspace, which plan mode
 * reads from `readOnlyHint`.
 */
export function workerMcpServers(c: RunContext) {
  const server = createSdkMcpServer({
    name: WORKER_SERVER,
    // Loaded from the start, so the worker needn't search for it first.
    alwaysLoad: true,
    tools: reportingTools(c).map(({ name, description, schema, call }) =>
      tool(
        name,
        description,
        schema.shape,
        async (input) => {
          const { text, isError } = call(input);

          return {
            content: [{ type: "text", text }],
            ...(isError && { isError }),
          };
        },
        { annotations: { readOnlyHint: true } },
      ),
    ),
  });

  return { [WORKER_SERVER]: server };
}
