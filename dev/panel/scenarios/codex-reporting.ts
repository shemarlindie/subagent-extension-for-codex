import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";

export const codexReportingTask: Task = {
  ...taskBase,
  ...timestamps(270, 3),
  id: "preview-codex-reporting",
  title: "Document the cache policy",
  description: "Document how cached reads count toward usage.",
  provider: "codex",
  model: "gpt-6-luna",
  reasoning_effort: "low",
  provider_options: {
    codex: {
      permission_profile: "ask",
      project_config: false,
      integrations: false,
      subagents: false,
      approval_decider: "user",
    },
  },
  status: "completed",
  runtime_ms: 180000,
};

export const codexReporting = new Timeline(
  codexReportingTask.id,
  at(270),
  8500,
);

codexReporting.add("task.started");

codexReporting.add("agent.message", {
  role: "assistant",
  phase: "commentary",
  message_id: "commentary",
  text: "I found the cache policy in the storage guide. I’ll update its example.",
});

codexReporting.add("tool.started", {
  id: "shell",
  name: "Shell",
  input: { command: "cat docs/storage.md" },
});

codexReporting.add("tool.completed", {
  id: "shell",
  name: "Shell",
  error: false,
});

codexReporting.add("tool.started", {
  id: "patch",
  name: "Apply patch",
  input: { path: "docs/storage.md" },
});

codexReporting.add("tool.completed", {
  id: "patch",
  name: "Apply patch",
  error: false,
});

codexReporting.reply(
  "Updated the storage guide with a cached-read example.",
  1,
  { recap: "The guide now explains how cached reads count toward usage." },
);

codexReporting.add("task.turn_ended", {
  turn: 1,
  outcome: "completed",
  runtime_ms: 180000,
  cost_usd: null,
});

codexReporting.add("task.completed");
