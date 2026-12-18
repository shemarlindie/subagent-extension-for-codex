import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  at,
  settingOptions,
  taskBase,
  timestamps,
  worktree,
} from "./scenario-context.ts";
import { begin, lifecycle, Timeline } from "./timeline.ts";

const questionInput = {
  questions: [
    {
      question: "Which config format should the loader support first?",
      header: "Format",
      multiSelect: false,
      options: [
        { label: "YAML", description: "Readable; needs a parser dependency." },
        { label: "TOML", description: "Strict and small; fewer surprises." },
        { label: "JSON", description: "Already parsed everywhere." },
      ],
    },
  ],
};

// One AskUserQuestion call stacks several questions, mixing single and multiple choice.
const stackedQuestionInput = {
  questions: [
    {
      question: "Which sign-in methods should ship in the first release?",
      header: "Methods",
      multiSelect: true,
      options: [
        { label: "Passkeys", description: "Phishing-resistant; newest flow." },
        { label: "Email link", description: "No password to remember." },
        { label: "Google", description: "Most requested by beta users." },
        { label: "GitHub", description: "Useful for the developer tier." },
      ],
    },
    {
      question: "How should existing sessions migrate?",
      header: "Sessions",
      multiSelect: false,
      options: [
        {
          label: "Keep them",
          description: "Old tokens stay valid until they expire.",
        },
        {
          label: "Sign out all",
          description: "Clean cut-over; everyone signs in again.",
        },
      ],
    },
    {
      question: "Where should the rollout start?",
      header: "Rollout",
      multiSelect: false,
      options: [
        { label: "Staff only", description: "Internal accounts for a week." },
        { label: "10% of users", description: "Gradual, behind a flag." },
        { label: "Everyone", description: "Single release, no flag." },
      ],
    },
  ],
};

// --- Waiting on a question (AskUserQuestion) ---------------------------------
const question = new Timeline("preview-question", at(45), 300);
begin(question, ["Read", "Grep", "AskUserQuestion"]);
question.say("The loader has three plausible formats, so I need a decision.");

question.tool(
  "Grep",
  { pattern: "loadConfig", path: "src" },
  "src/config.ts:12:export function loadConfig(path: string)",
);

question.add("agent.input_required", {
  request: {
    id: "preview-question-request",
    tool: "AskUserQuestion",
    kind: "question",
    input: questionInput,
  },
});

question.sdk({
  type: "system",
  subtype: "session_state_changed",
  state: "requires_action",
});

// --- Waiting on stacked questions (one AskUserQuestion, several questions) ---
const stacked = new Timeline("preview-stacked-questions", at(50), 300);
begin(stacked, ["Read", "Grep", "AskUserQuestion"]);
stacked.say("The rollout plan depends on three product decisions.");

stacked.add("agent.input_required", {
  request: {
    id: "preview-stacked-questions-request",
    tool: "AskUserQuestion",
    kind: "question",
    input: stackedQuestionInput,
  },
});

stacked.sdk({
  type: "system",
  subtype: "session_state_changed",
  state: "requires_action",
});

const permission = lifecycle(
  "preview-input",
  25,
  ["task.queued"],
  ["task.started", { turn: 1 }],
  [
    "agent.input_required",
    {
      request: {
        id: "preview-request",
        tool: "Bash",
        kind: "permission",
        input: {
          command: "npm run typecheck",
          description:
            "Check the session-state change in the isolated worktree.",
        },
      },
    },
  ],
);

const noteBody =
  "Session expiry regressed when the refresh token rotated during an in-flight request; the retry used the stale token.";

// A Codex MCP tool call that needs one-time human approval.
const mcpToolRequest = {
  id: "preview-mcp-tool-request",
  tool: "Codex MCP tool",
  kind: "permission",
  presentation: {
    description: "Allow the notes MCP server to run save_note?",
    approveLabel: "Approve once",
    input: { title: "Fixture", body: noteBody },
  },
  required_decider: "user",
  input: {
    server: "notes",
    tool: "save_note",
    arguments: [
      { name: "title", value: "Fixture" },
      { name: "body", value: noteBody },
    ],
  },
} satisfies Task["pending_input"];

const mcpTool = lifecycle(
  "preview-mcp-tool",
  30,
  ["task.queued"],
  ["task.started", { turn: 1 }],
  ["agent.input_required", { request: mcpToolRequest }],
);

// The same MCP tool call from Claude, which sends the arguments as its input.
const claudeMcpToolRequest = {
  id: "preview-claude-mcp-tool-request",
  tool: "mcp__notes__save_note",
  kind: "permission",
  input: { title: "Fixture", body: noteBody },
} satisfies Task["pending_input"];

// An edit Claude asks to make, shown as a diff.
const editRequest = {
  id: "preview-edit-permission-request",
  tool: "Edit",
  kind: "permission",
  input: {
    file_path: "/demo/app/src/session/refresh.ts",
    old_string:
      "export async function refresh(session: Session) {\n  const token = session.refreshToken;\n  return exchange(token);\n}",
    new_string:
      "export async function refresh(session: Session) {\n  const token = await session.currentRefreshToken();\n  return exchange(token);\n}",
  },
} satisfies Task["pending_input"];

const claudeMcpTool = lifecycle(
  "preview-claude-mcp-tool",
  31,
  ["task.queued"],
  ["task.started", { turn: 1 }],
  ["agent.input_required", { request: claudeMcpToolRequest }],
);

export const inputTasks: Task[] = [
  {
    ...taskBase,
    id: "preview-question",
    title: "Migrate the config loader",
    description:
      "Move the config loader to a typed schema and keep backwards compatibility.",
    worker_profile: "implementer",
    provider_options: settingOptions(),
    status: "waiting",
    waiting_reason: "waiting_for_user",
    runtime_ms: 120000,
    run_started_at: at(45),
    pending_input: {
      id: "preview-question-request",
      tool: "AskUserQuestion",
      kind: "question",
      input: questionInput,
    },
    ...timestamps(45, 1),
  },
  {
    ...taskBase,
    id: "preview-stacked-questions",
    title: "Plan the sign-in rollout",
    description:
      "Draft the rollout plan for the new sign-in service, including session migration.",
    worker_profile: "researcher",
    status: "waiting",
    waiting_reason: "waiting_for_user",
    runtime_ms: 90000,
    run_started_at: at(50),
    pending_input: {
      id: "preview-stacked-questions-request",
      tool: "AskUserQuestion",
      kind: "question",
      input: stackedQuestionInput,
    },
    ...timestamps(50, 1),
  },
  {
    ...taskBase,
    id: "preview-input",
    title: "Investigate session expiry regression",
    description:
      "Trace the session expiry regression and identify the first incorrect state transition.",
    worker_profile: "implementer",
    provider_options: settingOptions(),
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    pending_input: {
      id: "preview-request",
      tool: "Bash",
      kind: "permission",
      input: {
        command: "npm run typecheck",
        description: "Check the session-state change in the isolated worktree.",
      },
    },
    ...timestamps(25, 1),
  },
  {
    ...taskBase,
    id: "preview-mcp-tool",
    provider: "codex",
    title: "Save the expiry findings",
    description: "Record the session expiry findings in the team notes.",
    worker_profile: "implementer",
    provider_options: {
      codex: { permission_profile: "ask", approval_decider: "parent_agent" },
    },
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    pending_input: mcpToolRequest,
    ...timestamps(30, 1),
  },
  {
    ...taskBase,
    id: "preview-claude-mcp-tool",
    title: "File the expiry findings",
    description: "Record the session expiry findings in the team notes.",
    worker_profile: "implementer",
    provider_options: settingOptions(),
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    pending_input: claudeMcpToolRequest,
    ...timestamps(31, 1),
  },
  {
    ...taskBase,
    id: "preview-edit-permission",
    title: "Use the rotated refresh token",
    description: "Read the current refresh token when the session refreshes.",
    worker_profile: "implementer",
    provider_options: settingOptions(),
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    pending_input: editRequest,
    ...timestamps(31, 2),
  },
  {
    ...taskBase,
    id: "preview-oversized-permission",
    title: "Regenerate the session fixtures",
    description: "Rewrite the recorded session fixtures from the new schema.",
    worker_profile: "implementer",
    provider_options: settingOptions(),
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    pending_input: {
      id: "preview-oversized-request",
      tool: "Write",
      kind: "permission",
      input: {
        file_path: "/demo/fixtures/sessions.json",
        content: '{"session":"expired"}\n'.repeat(20000),
      },
    },
    ...timestamps(32, 1),
  },
  {
    ...taskBase,
    ...worktree("preview-folder-trust"),
    id: "preview-folder-trust",
    provider: "codex",
    title: "Check the session-state diff",
    description: "Compare the session-state change against the last release.",
    worker_profile: "implementer",
    provider_options: {
      codex: { permission_profile: "ask", approval_decider: "user" },
    },
    status: "waiting",
    waiting_reason: "waiting_for_permission",
    // Codex hasn't been told whether to trust the task's worktree yet.
    folder_trust_pending: true,
    pending_input: {
      id: "preview-folder-trust-request",
      tool: "Bash",
      kind: "permission",
      input: {
        command: "git diff --stat HEAD~3 -- src/session",
        description: "Check the session-state change in the isolated worktree.",
      },
    },
    ...timestamps(33, 1),
  },
];

export const inputTimelines = [
  question,
  stacked,
  permission,
  mcpTool,
  claudeMcpTool,
];
