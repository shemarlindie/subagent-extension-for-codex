import type { ActivityContent } from "../providers/activity/presentation-contract.ts";
import type { TaskEventPayloadMap } from "../tasks/event-contract.ts";
import type {
  AgentPlanPayload,
  TaskPlanEndedPayload,
} from "../tasks/plan-contract.ts";
import type {
  AgentVisualPayload,
  ViewedImage,
} from "../tasks/visual-contract.ts";
import type { WrapUp } from "../tasks/wrap-up-contract.ts";

export interface EventEnvelope {
  id: number;
  task_id: string;
  type: string;
  timestamp: string;
  /** Provider occurrence time, when available. */
  occurred_at?: string | null;
  data: Record<string, unknown>;
}

interface OriginatedPayload {
  /** Original service turn for child activity delivered during a later turn. */
  service_turn?: number;
  agent_origin?: {
    thread_id: string;
    turn_id: string;
    parent_thread_id: string;
    name?: string;
  };
}

interface ToolStartedPayload extends OriginatedPayload {
  child_lifecycle?: {
    thread_id: string;
    kind: "started" | "completed" | "interrupted";
    name?: string;
  };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface ToolCompletedPayload extends ToolStartedPayload {
  /** Native start time for a tool whose start event may be outside the visible window. */
  started_at?: string;
  error?: boolean;
  /** Show a bounded text result directly in its Activity row. */
  preview?: "text" | "markdown" | "tail";
  /** Page searched by a find-in-page action. */
  page_url?: string;
  /** An older Codex generated image, which Chat no longer shows. */
  generated_image?: true;
  /** An image the worker viewed, which Chat shows. */
  viewed_image?: ViewedImage;
  content?: string | ActivityContent[];
}

interface AgentMessageFields extends OriginatedPayload {
  message_id?: string;
  parent_tool_use_id?: string | null;
}

interface AgentMessagePayload extends AgentMessageFields {
  phase?: "commentary" | "final_answer";
  role: "assistant";
  text: string;
  content?: ActivityContent | ActivityContent[];
}

interface AgentContentPayload extends AgentMessageFields {
  role: "assistant" | "user";
  content: ActivityContent | ActivityContent[];
  text?: string;
}

interface AgentReplyPayload {
  text: string;
  turn: number;
  /** The text is what a command such as /compact printed. */
  command_output?: true;
  wrap_up?: WrapUp;
}

interface AgentStartedPayload {
  model?: string;
  tools?: string[];
}

/** A session runs with something other than what the task asked for. */
interface AgentLimitedPayload {
  setting:
    "permission_mode" | "permission_profile" | "model" | "reasoning_effort";
  requested: string;
  effective: string;
  /** A sentence for the user, saying what the task runs with and why. */
  reason: string;
}

interface AgentCompletedPayload {
  cost_usd?: number;
  total_cost_usd?: number;
  duration_ms?: number;
  result?: string;
  subtype?: string;
  is_error?: boolean;
  errors?: string[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

interface AgentInputRequiredPayload {
  request?: {
    id: string;
    tool: string;
    kind: "question" | "permission";
    input: Record<string, unknown>;
  };
}

interface AgentInputSubmittedPayload {
  approved: boolean;
}

interface AgentPermissionDecidedPayload {
  tool: string;
  input: Record<string, unknown>;
  approval_mode: "ask_user" | "parent_agent" | "auto_approve" | "deny";
  approved: boolean;
  authority: "policy";
}

interface AgentInputDecisionPayload {
  request_id: string;
  approved: boolean;
  authority: "user" | "parent";
  /** A question's answers as the worker receives them, keyed by question. */
  answers?: Record<string, string>;
}

export interface EventPayloadMap extends TaskEventPayloadMap {
  "tool.started": ToolStartedPayload;
  "tool.completed": ToolCompletedPayload;
  "agent.message": AgentMessagePayload;
  "agent.content": AgentContentPayload;
  "agent.reply": AgentReplyPayload;
  "agent.started": AgentStartedPayload;
  "agent.compacted": { tokens?: { before: number; after: number } };
  "agent.limited": AgentLimitedPayload;
  "agent.completed": AgentCompletedPayload;
  "agent.input_required": AgentInputRequiredPayload;
  "agent.input_submitted": AgentInputSubmittedPayload;
  "agent.permission_decided": AgentPermissionDecidedPayload;
  "agent.input_decision": AgentInputDecisionPayload;
  "agent.plan": AgentPlanPayload;
  "task.plan_ended": TaskPlanEndedPayload;
  "agent.visual": AgentVisualPayload;
}
