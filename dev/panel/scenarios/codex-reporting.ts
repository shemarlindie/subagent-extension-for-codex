import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps, worktree } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";

export const codexReportingTask: Task = {
  ...taskBase,
  ...worktree("preview-codex-reporting"),
  ...timestamps(270, 3),
  id: "preview-codex-reporting",
  title: "Document the cache policy",
  description: "Document how cached reads count toward usage.",
  provider: "codex",
  session_id: "preview-codex-session",
  model: "gpt-6-luna",
  reasoning_effort: "low",
  provider_options: {
    codex: {
      token_usage: {
        thread_id: "preview-codex-session",
        through_turn: 1,
        total: {
          totalTokens: 74000,
          inputTokens: 72200,
          cachedInputTokens: 64000,
          cacheWriteInputTokens: 0,
          outputTokens: 1800,
          reasoningOutputTokens: 0,
        },
      },
      context_usage: {
        total_tokens: 32100,
        window_tokens: 200000,
        auto_compact_tokens: null,
        categories: [
          { name: "Uncached input", tokens: 5200 },
          { name: "Cached input", tokens: 26000 },
          { name: "Output", tokens: 900 },
        ],
      },
      permission_profile: "ask",
      project_config: false,
      integrations: false,
      subagents: true,
      approval_decider: "user",
    },
  },
  status: "completed",
  runtime_ms: 180000,
  visuals: 1,
};

export const codexReporting = new Timeline(
  codexReportingTask.id,
  at(270),
  8500,
);

codexReporting.add("task.started", { turn: 1 });

const step = "Update the cached-read example";

codexReporting.add("agent.plan", {
  steps: [{ content: step, status: "in_progress" }],
});

codexReporting.add("agent.message", {
  role: "assistant",
  phase: "commentary",
  message_id: "commentary",
  text: "I found the cache policy in the storage guide. I’ll update its example.",
});

const child = {
  thread_id: "preview-agent-a9c7de01",
  name: "Check storage",
  parent_thread_id: "preview-codex-session",
  turn_id: "preview-child-turn",
};

const spawn = {
  id: "spawn",
  name: "Started Check storage · Verify cached reads",
  input: { thread_id: child.thread_id, model: "gpt-6-luna", effort: "low" },
};

codexReporting.add("tool.started", spawn);
codexReporting.add("tool.completed", spawn);

codexReporting.add("tool.started", {
  agent_origin: child,
  id: "shell",
  name: "Shell",
  input: { command: "cat docs/storage.md" },
});

codexReporting.add("tool.completed", {
  agent_origin: child,
  id: "shell",
  name: "Shell",
  error: false,
});

codexReporting.add("agent.message", {
  agent_origin: child,
  role: "assistant",
  phase: "commentary",
  text: "The storage guide counts cached reads separately.",
});

const finish = {
  id: "finished",
  name: "Finished Check storage",
  input: { thread_id: child.thread_id },
};

codexReporting.add("tool.started", finish);
codexReporting.add("tool.completed", finish);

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

codexReporting.add("agent.compacted");

const visual = { visual: 1, title: "Cache accounting" };

codexReporting.add("agent.visual", {
  ...visual,
  code: '<svg width="260" height="32" viewBox="0 0 260 32"><text x="6" y="22" fill="var(--text)">Input tokens</text></svg>',
});

codexReporting.add("agent.compacted", {
  tokens: { before: 16774, after: 11831 },
});

codexReporting.add("agent.visual", {
  ...visual,
  code: '<svg width="260" height="32" viewBox="0 0 260 32"><text x="6" y="22" fill="var(--text)">Input = cached + uncached</text></svg>',
});

const finishedSteps = [{ content: step, status: "completed" }];
codexReporting.add("agent.plan", { steps: finishedSteps, changed: [0] });
codexReporting.add("task.plan_ended", { steps: finishedSteps });

codexReporting.add("agent.completed", {
  duration_ms: 180000,
  usage: {
    input_tokens: 8200,
    cache_read_input_tokens: 64000,
    output_tokens: 1800,
  },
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
