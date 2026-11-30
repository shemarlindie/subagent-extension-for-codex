import {
  createSdkMcpServer,
  tool,
  type HookCallback,
} from "@anthropic-ai/claude-agent-sdk";

import { reportingTools } from "../../../../core/service/features/providers/reporting/worker-tools.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { pinnedPlan } from "../../../../core/shared/tasks/plan.ts";
import { WORKER_SERVER, workerTool } from "./worker-tool-names.ts";

/**
 * The system prompt paragraph about the worker tools. It names each tool in
 * full on first mention, since a bare name is a tool the worker doesn't have.
 */
export const workerToolsPrompt = `Your \`${workerTool("*")}\` tools show your work in the user's panel. Use \`${workerTool("update_plan")}\` to show your plan as a checklist there. The user follows your progress in the panel while you work, so keeping it is part of the task. For any request that edits files or runs more than one command, send the whole plan with your very first tool call, even one that only reads a file. As each step finishes, advance in the same message as the call that starts the next. Don't restate the plan as a list in your reply.

When the work is done, call \`${workerTool("wrap_up")}\`, then write your final reply in full. Its box under your reply tells the user where things stand and asks them anything the next move waits on.

The panel renders your replies as Markdown, and shows charts, diagrams and other visuals you pass to \`${workerTool("show_visual")}\`.`;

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

    const steps = plan.steps.map(
      (s, i) => `${i + 1}. [${s.status}] ${s.content}`,
    );

    return {
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: [
          "Your plan for this task, as the user's panel shows it:",
          ...steps,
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
    tools: reportingTools(c).map(({ name, description, shape, call }) =>
      tool(name, description, shape, async (input) => call(input), {
        annotations: { readOnlyHint: true },
      }),
    ),
  });

  return { [WORKER_SERVER]: server };
}
