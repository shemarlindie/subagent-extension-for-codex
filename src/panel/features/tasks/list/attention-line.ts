import { rowStatus } from "../../../../core/shared/tasks/task-status.ts";
import type { Task } from "../../../app/state/types.ts";
import { fileName } from "../../file-preview/file-format.ts";
import { openAsk } from "../chat/chat-model.ts";
import { pendingQuestions } from "./selectors.ts";
import { statusTone } from "./task-status.ts";

type Request = NonNullable<Task["pending_input"]>;

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** File tools, named by the verb a reader expects. */
const FILE_VERBS: Partial<Record<string, string>> = {
  Write: "Write",
  Edit: "Edit",
  MultiEdit: "Edit",
  NotebookEdit: "Edit",
  Read: "Read",
};

/** A Claude MCP tool's own name, without the `mcp__server__` prefix. */
const mcpToolName = (tool: string) =>
  tool.startsWith("mcp__") ? tool.split("__").slice(2).join("__") : undefined;

/** What a permission request would do: "Run npm test", "Edit app.ts". */
function permissionAction({ tool, input, presentation }: Request) {
  const command = text(input.command);
  if (command) return `Run ${command.split("\n")[0]}`;

  const path = text(input.file_path) ?? text(input.notebook_path);
  if (path) return `${FILE_VERBS[tool] ?? tool} ${fileName(path)}`;

  // Codex sends an MCP call's tool in its input, Claude in the tool name.
  const mcpTool = (text(input.server) && text(input.tool)) || mcpToolName(tool);
  if (mcpTool) return `Run ${mcpTool}`;

  const url = text(input.url);
  if (url) return `Fetch ${url}`;

  return (
    text(input.description) ?? text(presentation?.description) ?? `Use ${tool}`
  );
}

/** A permission request as the question it puts to the user: "Edit app.ts?" */
const permissionLine = (request: Request) =>
  permissionAction(request).replace(/[.?]*$/, "?");

/** The first question, and how many more follow. */
function questionLine(task: Task) {
  const [first, ...rest] = pendingQuestions(task);
  const question = text(first?.question) ?? "Answer the worker’s question";

  return rest.length ? `${question} +${rest.length} more` : question;
}

/**
 * What a task that needs attention waits on, for the line under its title:
 * the worker's question, a permission request asked as a question, or the
 * status that pauses it, such as a rate limit. Undefined for other tasks.
 */
export function attentionLine(task: Task) {
  const ask = openAsk(task);
  if (ask) return ask;

  const request = task.pending_input;
  if (request?.kind === "question") return questionLine(task);
  if (request) return permissionLine(request);

  const { kind, label } = rowStatus(task);

  return statusTone(kind) === "attention" ? label : undefined;
}
