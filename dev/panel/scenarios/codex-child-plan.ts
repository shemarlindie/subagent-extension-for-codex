import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";

export const childPlanTask: Task = {
  ...taskBase,
  ...timestamps(180, 1),
  provider_options: {},
  id: "preview-codex-child-plan",
  provider: "codex",
  model: "gpt-6-luna",
  title: "Review reconnect behavior",
  description: "Check whether child activity survives a reconnect.",
  status: "running",
  turn: 2,
  plan: {
    steps: [
      { content: "Identify the affected paths", status: "completed" },
      { content: "Review each area in parallel", status: "in_progress" },
      ...[
        "Check message order",
        "Review interrupted work",
        "Verify the final reply",
        "Run the suite",
        "Summarize the findings",
      ].map((content) => ({ content, status: "pending" as const })),
    ],
  },
};

export const childPlan = new Timeline(childPlanTask.id, at(180), 38500);
childPlan.add("task.started", { turn: 1 });
const history = { thread_id: "preview-history", name: "History" };

childPlan.add("tool.completed", {
  id: "spawn-history",
  child_lifecycle: { ...history, kind: "started" },
});

childPlan.reply("The history check is running.");

childPlan.add("task.turn_ended", {
  turn: 1,
  outcome: "completed",
  runtime_ms: 4200,
  cost_usd: null,
});

childPlan.add("task.instruction", {
  message_id: "preview-review-areas",
  message: "Review the remaining areas in parallel.",
  from: "user",
  delivery: "queue",
});

childPlan.add("task.started", { turn: 2 });

childPlan.add("tool.completed", {
  id: "finish-history",
  service_turn: 1,
  child_lifecycle: { ...history, kind: "completed" },
});

for (const [name, action, outcome] of [
  ["Parser", "Reading the event contract."],
  ["Storage", "The event index covers child lookups.", "completed"],
  ["Reconnect", "Comparing replay order."],
  ["Panel", "The cards fit at 360 px.", "completed"],
  ["Keyboard", "Checking focus retention.", "interrupted"],
  ["Fixtures", "Reading the test scenarios."],
]) {
  const origin = {
    name,
    thread_id: `preview-${name}`,
    parent_thread_id: "preview-reconnect",
    turn_id: "first",
  };

  childPlan.add("tool.completed", {
    id: `spawn-${name}`,
    name: `Started ${name}`,
    child_lifecycle: { thread_id: origin.thread_id, name, kind: "started" },
  });

  childPlan.add("agent.message", {
    role: "assistant",
    text: action,
    ...(outcome === "completed" && { phase: "final_answer" }),
    agent_origin: origin,
  });

  if (outcome) {
    childPlan.add("tool.completed", {
      id: `end-${name}`,
      name: `${outcome} ${name}`,
      child_lifecycle: { thread_id: origin.thread_id, name, kind: outcome },
    });
  }
}

childPlan.add("agent.message", {
  role: "assistant",
  text: "Storage and layout checks passed. I’m comparing event order across reconnects.",
});
