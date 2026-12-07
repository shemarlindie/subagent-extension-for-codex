import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps } from "./scenario-context.ts";
import { begin, text, Timeline } from "./timeline.ts";

// Two Claude subagents and their parent work at the same time. The changelog
// child runs in the background and finishes, and the test child fails.
export const claudeChildrenTask: Task = {
  ...taskBase,
  id: "preview-claude-children",
  title: "Check the release is ready",
  description: "Check the changelog, tests and release script for 2.4.",
  status: "completed",
  model: "sonnet",
  runtime_ms: 96000,
  cost_usd: 0.38,
  ...timestamps(190, 2),
};

export const claudeChildren = new Timeline(
  claudeChildrenTask.id,
  at(190),
  41000,
);

const t = claudeChildren;
begin(t, ["Agent", "Read", "Grep", "Glob"]);

t.say(
  "I'll check the changelog and the tests in parallel while I read the release script.",
);

function spawn(
  taskId: string,
  description: string,
  prompt: string,
  background: boolean,
) {
  const subagent_type = "general-purpose";

  const call = t.toolStart("Agent", {
    description,
    subagent_type,
    prompt,
    ...(background && { run_in_background: true }),
  });

  t.sdk({
    type: "system",
    subtype: "task_started",
    task_id: taskId,
    tool_use_id: call,
    description,
    subagent_type,
    is_backgrounded: background,
    task_type: "local_agent",
    prompt,
  });

  return call;
}

function childTool(
  parent: string,
  id: string,
  name: string,
  input: Record<string, unknown>,
  content: string,
) {
  t.assistant([{ type: "tool_use", id, name, input }], undefined, null, parent);

  t.userMessage(
    [{ type: "tool_result", tool_use_id: id, content }],
    undefined,
    parent,
  );
}

const changelog = spawn(
  "preview-task-changelog",
  "Check the changelog",
  "Check that CHANGELOG.md has an entry for 2.4 that lists every merged change.",
  true,
);

t.toolDone(changelog, "Async agent launched successfully.");

const tests = spawn(
  "preview-task-tests",
  "Check the tests",
  "Find release tests that are skipped or missing for 2.4.",
  false,
);

t.tool(
  "Read",
  { file_path: "scripts/release.mjs" },
  "export async function release(version) {",
);

childTool(
  changelog,
  "toolu_changelog_read",
  "Read",
  { file_path: "CHANGELOG.md" },
  "## 2.4.0\n- Faster sync\n- Retry failed uploads",
);

childTool(
  tests,
  "toolu_tests_grep",
  "Grep",
  { pattern: "it.skip", path: "tests/release" },
  "tests/release/upload.test.ts:42: it.skip('retries a failed upload'",
);

t.sdk({
  type: "system",
  subtype: "task_progress",
  task_id: "preview-task-tests",
  tool_use_id: tests,
  description: "Searching tests/release",
  subagent_type: "general-purpose",
  usage: { total_tokens: 9200, tool_uses: 1, duration_ms: 1400 },
  last_tool_name: "Grep",
});

t.assistant(
  [text("The upload retry test is skipped, so I'll check why.")],
  undefined,
  null,
  tests,
);

t.say("The release script reads the version from package.json.");

const changelogSummary =
  "CHANGELOG.md has a 2.4.0 entry listing both merged changes.";

t.assistant([text(changelogSummary)], undefined, null, changelog);

t.sdk({
  type: "system",
  subtype: "task_notification",
  task_id: "preview-task-changelog",
  tool_use_id: changelog,
  status: "completed",
  output_file: "/demo/project/.tasks/preview-task-changelog.output",
  summary: changelogSummary,
});

const testsFailure = "Reading tests/release/upload.test.ts failed: EACCES.";

t.sdk({
  type: "system",
  subtype: "task_notification",
  task_id: "preview-task-tests",
  tool_use_id: tests,
  status: "failed",
  output_file: "/demo/project/.tasks/preview-task-tests.output",
  summary: testsFailure,
});

t.toolDone(tests, testsFailure, true);

t.finish(
  "The changelog is ready, but the upload retry test is skipped and the test check couldn't read it.",
  1,
  { duration_ms: 96000, total_cost_usd: 0.38 },
);
