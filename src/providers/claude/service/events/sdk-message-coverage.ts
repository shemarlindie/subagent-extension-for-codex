// Exhaustive maps require each SDK upgrade to review the new message kinds.
import type {
  SDKAssistantMessageError,
  SDKMessage,
  SDKPartialAssistantMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";

const systemTitles = {
  init: "Claude connected",
  status: "Claude status",
  api_retry: "Retrying API request",
  compact_boundary: undefined,
  control_request_progress: undefined,
  model_refusal_fallback: undefined,
  model_refusal_no_fallback: undefined,
  local_command_output: "Command output",
  hook_started: "Hook started",
  hook_progress: "Hook progress",
  hook_response: "Hook finished",
  plugin_install: "Plugin installation",
  task_notification: "Background task finished",
  task_started: "Background task started",
  task_updated: "Background task updated",
  task_progress: "Background task progress",
  background_tasks_changed: undefined,
  thinking_tokens: undefined,
  session_state_changed: "Session state changed",
  worker_shutting_down: undefined,
  commands_changed: undefined,
  notification: "Notification",
  files_persisted: "Files saved",
  memory_recall: "Recalled from memory",
  elicitation_complete: "Input completed",
  permission_denied: "Permission denied",
  mirror_error: "Transcript sync failed",
  session_writes_lost: "Session not fully saved",
  informational: undefined,
} satisfies Record<
  Extract<SDKMessage, { type: "system" }>["subtype"],
  string | undefined
>;

const messageTitles = {
  assistant: "Claude response",
  user: "User message",
  system: undefined,
  result: undefined,
  stream_event: "Response streaming",
  tool_progress: "Tool running",
  tool_use_summary: "Tool summary",
  auth_status: "Authentication",
  rate_limit_event: "Rate limit update",
  prompt_suggestion: "Suggested next prompt",
  conversation_reset: undefined,
} satisfies Record<SDKMessage["type"], string | undefined>;

/** SDK kinds without a display title use their humanized native name. */
export const sdkTitles: Record<string, string | undefined> = {
  ...messageTitles,
  ...systemTitles,
  compact_summary: "Compaction summary",
};

const assistantErrors: Record<SDKAssistantMessageError, true> = {
  authentication_failed: true,
  oauth_org_not_allowed: true,
  account_on_hold: true,
  verification_required: true,
  billing_error: true,
  rate_limit: true,
  overloaded: true,
  invalid_request: true,
  model_not_found: true,
  server_error: true,
  unknown: true,
  max_output_tokens: true,
  cloud_credential_error: true,
};

void assistantErrors;

// Runtime and saved content share a decoder. Review its opaque fallbacks when the SDK changes.
type SdkBlock =
  | Extract<SDKMessage, { type: "assistant" }>["message"]["content"][number]
  | Exclude<SDKUserMessage["message"]["content"], string>[number];

type ToolResult = Extract<SdkBlock, { type: "tool_result" }>;

type NestedBlock = Exclude<NonNullable<ToolResult["content"]>, string>[number];

type StreamFrame = SDKPartialAssistantMessage["event"];

type Delta = Extract<StreamFrame, { type: "content_block_delta" }>["delta"];

const contentTypes: Record<(SdkBlock | NestedBlock | Delta)["type"], true> = {
  text: true,
  thinking: true,
  input_json_delta: true,
  tool_use: true,
  tool_result: true,
  advisor_tool_result: true,
  bash_code_execution_tool_result: true,
  citations_delta: true,
  code_execution_tool_result: true,
  compaction_delta: true,
  compaction: true,
  container_upload: true,
  document: true,
  image: true,
  mcp_tool_result: true,
  mcp_tool_use: true,
  redacted_thinking: true,
  search_result: true,
  server_tool_use: true,
  signature_delta: true,
  text_delta: true,
  text_editor_code_execution_tool_result: true,
  thinking_delta: true,
  tool_reference: true,
  tool_search_tool_result: true,
  web_fetch_tool_result: true,
  web_search_tool_result: true,
};

void contentTypes;

const streamFrames: Record<StreamFrame["type"], true> = {
  message_start: true,
  message_delta: true,
  message_stop: true,
  content_block_start: true,
  content_block_delta: true,
  content_block_stop: true,
};

void streamFrames;
