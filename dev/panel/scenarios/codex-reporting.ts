import type { ChildAgentOrigin } from "../../../src/core/shared/events/types.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps, worktree } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";
import { fileVisual, sparklinePng } from "./visual-files.ts";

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
      project_config: true,
      project_trust_from_turn: 2,
      integrations: false,
      subagents: true,
      approval_decider: "user",
    },
  },
  status: "completed",
  runtime_ms: 180000,
  visuals: 2,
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

const storage: ChildAgentOrigin = {
  thread_id: "preview-agent-a9c7de01",
  name: "Check storage",
  parent_thread_id: "preview-codex-session",
  turn_id: "preview-storage-turn",
};

const audit: ChildAgentOrigin = {
  thread_id: "preview-agent-f74a2be3",
  parent_thread_id: "preview-codex-session",
  turn_id: "preview-audit-turn",
};

const usage: ChildAgentOrigin = {
  thread_id: "preview-agent-bd04ea02",
  name: "Check usage",
  parent_thread_id: "preview-codex-session",
  turn_id: "preview-usage-turn",
};

export const reportingSessionTree = {
  root: storage.parent_thread_id,
  children: [storage.thread_id, usage.thread_id, audit.thread_id],
};

function childLifecycle(
  child: ChildAgentOrigin,
  event: "Started" | "Finished" | "Interrupted",
  occurredAt?: string,
) {
  const tool = {
    id: `${child.thread_id}-${event}`,
    child_lifecycle: {
      thread_id: child.thread_id,
      name: child.name,
      kind: (
        {
          Started: "started",
          Finished: "completed",
          Interrupted: "interrupted",
        } as const
      )[event],
    },
    name: `${event} ${child.name}`,
    input: {
      ...(event === "Started" && { model: "gpt-6-luna", effort: "low" }),
    },
  };

  codexReporting.add("tool.started", tool, undefined, occurredAt);
  codexReporting.add("tool.completed", tool, undefined, occurredAt);
}

function childShell(agent_origin: ChildAgentOrigin, command: string) {
  const tool = {
    id: agent_origin.thread_id + "-shell",
    name: "Shell",
    agent_origin,
  };

  codexReporting.add("tool.started", { ...tool, input: { command } });
  codexReporting.add("tool.completed", { ...tool, error: false });
}

function childMessage(
  agent_origin: ChildAgentOrigin,
  text: string,
  phase: "commentary" | "final_answer" = "commentary",
) {
  codexReporting.add("agent.message", {
    agent_origin,
    role: "assistant",
    phase,
    text,
  });
}

// The storage start is recovered after the live finish.
const storageStarted = new Date(
  Date.parse(codexReporting.end) + 1,
).toISOString();

childLifecycle(usage, "Started");
childShell(storage, "cat docs/storage.md");

const imageView = {
  id: "storage-diagram",
  name: "View image",
  input: { path: `${codexReportingTask.workspace}/docs/cache-layout.png` },
  agent_origin: storage,
};

codexReporting.add("tool.started", imageView);
codexReporting.add("tool.completed", imageView);
childMessage(storage, "The storage guide counts cached reads separately.");
childShell(usage, "rg -n cachedInputTokens src");
childMessage(usage, "The input total already includes cached reads.");

codexReporting.add("agent.message", {
  role: "assistant",
  phase: "commentary",
  text: "I’ll use one example for both the guide and the usage counters.",
});

childMessage(
  storage,
  "The example uses 1,000 input tokens, including 800 cached.",
  "final_answer",
);

childLifecycle(storage, "Finished");
childLifecycle(storage, "Started", storageStarted);
childMessage(usage, "That leaves 200 uncached input tokens.");

codexReporting.add("tool.completed", {
  id: "reasoning",
  agent_origin: usage,
  name: "Reasoning summary",
  preview: "markdown",
  content: "**Checking the example** against the published cache policy.",
});

/** A generated image's tool, by its file in the Codex home. */
function generatedImage(id: string, extra: Record<string, unknown> = {}) {
  const tool = { id, name: "Generate image" };
  codexReporting.add("tool.started", tool);

  codexReporting.add("tool.completed", {
    ...tool,
    input: {
      path: `/demo/codex-home/generated_images/${codexReportingTask.session_id}/${id}.png`,
    },
    ...extra,
  });
}

// An image from an older version, which Chat notes but no longer shows.
generatedImage("old-diagram", { generated_image: true });

// The service shows a new one as a visual.
generatedImage("cache-diagram");

codexReporting.add(
  "agent.visual",
  fileVisual(
    codexReportingTask.id,
    1,
    "Generated image",
    "cache-diagram.png",
    sparklinePng,
  ),
);

const limitedImage = { id: "limited-diagram", name: "Generate image" };
codexReporting.add("tool.started", limitedImage);

codexReporting.add("tool.completed", {
  ...limitedImage,
  error: true,
  content: "The image generation usage limit was reached.",
});

codexReporting.add("tool.started", { id: "lookup", name: "Web search" });

codexReporting.add("tool.completed", {
  id: "lookup",
  name: "Web search",
  input: { query: "openai prompt caching · cached tokens usage" },
});

codexReporting.add("tool.started", { id: "search", name: "Web search" });

codexReporting.add("tool.completed", {
  id: "search",
  name: "Web search",
  preview: "text",
  content: "Find “cached tokens”",
  page_url: "https://developers.openai.com/api/docs/guides/prompt-caching",
});

for (const [key, error, content] of [
  ["storage", false, "Cache value found"],
  ["missing", true, "Cache key not found"],
] as const) {
  const call = {
    id: "cache-" + key,
    name: "cache/lookup",
    input: { key },
    agent_origin: usage,
  };

  codexReporting.add("tool.started", call);

  codexReporting.add("tool.completed", {
    ...call,
    error,
    preview: "text",
    content,
  });
}

const countCommand = {
  id: "count",
  name: "Shell",
  input: { command: "npm run check:examples" },
};

codexReporting.add("tool.started", countCommand);

codexReporting.add("tool.completed", {
  ...countCommand,
  preview: "tail",
  content:
    "Checking the example inputs and outputs for each cache policy.\nVerified the lookup, write and expiry cases.\nAll examples passed.",
});

childLifecycle(usage, "Interrupted");

// This child's tool survived, but its name and outcome were never recorded.
childShell(audit, "cat docs/examples.md");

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

codexReporting.add("task.folder_trusted");
codexReporting.add("agent.compacted");

// An inline visual from an older version, which a file version replaces.
codexReporting.add("agent.visual", {
  visual: 2,
  title: "Cache accounting",
  code: '<svg width="260" height="32" viewBox="0 0 260 32"><text x="6" y="22" fill="var(--text)">Input tokens</text></svg>',
});

codexReporting.add("agent.compacted", {
  tokens: { before: 16774, after: 11831 },
});

codexReporting.add(
  "agent.visual",
  fileVisual(
    codexReportingTask.id,
    2,
    "Cache accounting",
    "cache-accounting.svg",
    '<svg width="260" height="32" viewBox="0 0 260 32"><text x="6" y="22" fill="var(--text)">Input = cached + uncached</text></svg>',
  ),
);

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

// Codex cites a workspace file and a PDF with no attachment record.
codexReporting.reply(
  'Updated the storage guide with a cached-read example. :codex-file-citation{path="/demo/data/worktrees/preview-codex-reporting/docs/storage.md" purpose="source"} The billing export confirms the cached rate. :codex-file-citation{path="/demo/reports/billing-export.pdf" purpose="source"}',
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
