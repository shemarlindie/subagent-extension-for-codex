import type { PlanStep } from "../../../../shared/tasks/plan-contract.ts";

export function numberedPlan(steps: PlanStep[]) {
  return steps
    .map((step, index) => `${index + 1}. [${step.status}] ${step.content}`)
    .join("\n");
}

/** Use the names exposed by the current worker transport. */
export function reportingPrompt(
  toolName: (name: "*" | "update_plan" | "wrap_up" | "show_visual") => string,
) {
  return `Your \`${toolName("*")}\` tools show your work in the user's panel. Use \`${toolName("update_plan")}\` to show your plan as a checklist there. The user follows your progress in the panel while you work, so keeping it is part of the task. For any request that edits files or runs more than one command, send the whole plan with your very first tool call, even one that only reads a file. As each step finishes, advance in the same message as the call that starts the next. Don't restate the plan as a list in your reply.

When the work is done, call \`${toolName("wrap_up")}\`, then write your final reply in full. Its box under your reply tells the user where things stand and asks them anything the next move waits on.

The panel renders your replies as Markdown, and shows charts, diagrams and other visuals you pass to \`${toolName("show_visual")}\`.`;
}
