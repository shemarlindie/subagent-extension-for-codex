import { z } from "zod";

import { AttachmentError } from "../attachments/attachment-error.ts";
import { panelAttachmentsSchema } from "../attachments/model.ts";
import { splitModel } from "../providers/model-provider.ts";
import type { TaskPlan } from "./plan.ts";
import { reasoningLevels } from "./reasoning.ts";
import type { WrapUp } from "./wrap-up-contract.ts";

export const roles = ["researcher", "reviewer", "implementer"] as const;

export const readOnlyRole = (role: string) =>
  role === "researcher" || role === "reviewer";

const MODEL_ID_MAX_LENGTH = 200;

export const MODEL_ID_TOO_LONG = `A model ID can have at most ${MODEL_ID_MAX_LENGTH} characters.`;

/** Whether a model's ID fits, not counting a provider tag such as `codex:`. */
export const modelIdFits = (value: string) =>
  splitModel(value.trim()).model.length <= MODEL_ID_MAX_LENGTH;

export const modelNameSchema = z
  .string()
  .trim()
  .refine(modelIdFits, MODEL_ID_TOO_LONG);

export const reasoningSchema = z.enum(["default", ...reasoningLevels]);

export const approvalModes = [
  "ask_user",
  "parent_agent",
  "auto_approve",
  "deny",
] as const;

export type ApprovalMode = (typeof approvalModes)[number];
export const approvalModeSchema = z.enum(approvalModes);

/** Who answers permission requests a provider's native checks leave open. */
export const approvalDeciderSchema = z.enum(["user", "parent_agent"]);

export const providerOptionsSchema = z.record(
  z.string(),
  z.record(z.string(), z.unknown()),
);

export type ProviderOptions = z.infer<typeof providerOptionsSchema>;

export const approvalLabels: Record<ApprovalMode, string> = {
  ask_user: "Ask user",
  parent_agent: "Parent agent",
  auto_approve: "Auto-approve in sandbox",
  deny: "Deny execution requests",
};

export const approvalRank: Record<ApprovalMode, number> = {
  deny: 0,
  ask_user: 1,
  parent_agent: 2,
  auto_approve: 3,
};

export type InputAuthority = "user" | "parent";

export const startSchema = z.object({
  provider_options: providerOptionsSchema
    .optional()
    .describe(
      "Provider-owned options, isolated under the selected provider ID and validated by that provider. Codex takes permission_profile and approval_decider. Claude takes permission_mode, approval_decider and sandbox. sandbox true runs Bash in Claude Code's sandbox. Only the user can set it false when settings turn it on.",
    ),
  approval_mode: approvalModeSchema
    .optional()
    .describe(
      "Whole-execution approval policy for providers that support it. Model calls cannot increase approval authority.",
    ),
  provider: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,39}$/)
    .describe(
      "Worker provider id from list_workers; only enabled providers can run. Omitted, the task runs on the provider its model belongs to, then the one its profile's saved model belongs to, then the default.",
    ),
  worker_profile: z
    .enum(roles)
    .default("implementer")
    .describe(
      "Codex reviewers and researchers always run read only. Claude reviewers and researchers default to plan mode.",
    ),
  model: modelNameSchema
    .optional()
    .describe(
      "Model ID or provider alias from list_workers, optionally tagged with its provider, as in codex:<model>. Blank inherits configured defaults. A model tagged with a provider other than the one passed is rejected.",
    ),
  reasoning_effort: reasoningSchema
    .optional()
    .describe("Reasoning. The default inherits configured defaults."),
  description: z
    .string()
    .min(1)
    .max(20000)
    .describe(
      "A short title line of under 80 characters, a blank line, then the full task instructions and details for the worker. The title line names the task, its branch and its worktree.",
    ),
  repository: z
    .string()
    .min(1)
    .describe(
      "Explicit absolute project folder from list_projects or get_current_project. Starting a task for the chat's unregistered Git root registers it when the user allows.",
    ),
  revision: z.string().default("HEAD"),
  conversation_id: z.string().optional(),
  attachments: panelAttachmentsSchema,
  workspace_strategy: z
    .enum(["worktree", "current_repo"])
    .default("current_repo")
    .describe(
      "current_repo uses the approved project folder directly, including uncommitted files, and requires revision HEAD. worktree creates an isolated checkout at revision without uncommitted files and needs a Git repository with at least one commit. Use it for isolated or parallel edits.",
    ),
  budget: z
    .object({
      max_runtime_minutes: z
        .number()
        .positive()
        .nullable()
        .default(null)
        .describe(
          "Runtime budget in minutes. Null disables the limit; new tasks have no runtime limit by default.",
        ),
      max_cost_usd: z
        .number()
        .positive()
        .nullable()
        .default(null)
        .describe(
          "Provider-native cost budget in USD. New tasks have no cost limit by default. Claude stops after a response reaches the budget, so a response can exceed it and interrupted usage may be missing. Null disables the budget; unsupported providers reject numeric limits.",
        ),
      max_tokens: z.number().int().positive().optional(),
    })
    .default({ max_runtime_minutes: null, max_cost_usd: null }),
});

export type Start = z.infer<typeof startSchema>;

/** Rejects `context`, which `attachments` replaced, where a parse would drop it. */
export function assertNoLegacyContext(input: unknown) {
  if (input && typeof input === "object" && Object.hasOwn(input, "context")) {
    throw new AttachmentError(
      "context was replaced by attachments. Pass project content by reference and chat-only notes inline.",
    );
  }
}

export const statuses = [
  "queued",
  "starting",
  "running",
  "waiting",
  "interrupted",
  "completed",
  "failed",
] as const;

type Status = (typeof statuses)[number];

/** Who sent a message: the user through the panel, or the parent agent. */
export type Sender = InputAuthority;

/** How a message reaches the worker; on an idle task, each starts the next turn. */
export const deliveries = ["steer", "queue", "interrupt"] as const;
export type Delivery = (typeof deliveries)[number];

/**
 * A follow-up's budget change. Each limit can only go up: a higher amount,
 * or null for no limit.
 */
export const budgetRaiseSchema = z
  .object({
    max_runtime_minutes: startSchema.shape.budget
      .unwrap()
      .shape.max_runtime_minutes.unwrap()
      .optional(),
    max_cost_usd: startSchema.shape.budget
      .unwrap()
      .shape.max_cost_usd.unwrap()
      .optional(),
  })
  .strict();

export type BudgetRaise = z.infer<typeof budgetRaiseSchema>;

/** A message after the first, with the id it keeps from when it's sent. */
export interface TaskMessage {
  /** A native submission awaiting proof of receipt or terminal absence. */
  submission?: "attempted" | "absent" | "uncertain";
  attachment_titles?: string[];
  id: string;
  message: string;
  from: Sender;
}

/** A message waiting in the task's queue for a turn of its own. */
export interface QueuedMessage extends TaskMessage {
  delivery: Delivery;
  /**
   * Its `task.instruction` is already recorded: a steer the turn ended
   * without taking, moved to the queue.
   */
  recorded?: boolean;
}

export interface InputPresentation {
  description: string;
  approveLabel: string;
  formMessage?: string;
  formTitle?: string;
  formApproveLabel?: string;
}

/** A replayable input belongs to one provider execution and keeps its service identity. */
export interface ExecutionInput {
  key: string;
  id: string;
  required_decider: "user" | "parent_agent";
  answer?: {
    approved: boolean;
    input?: Record<string, unknown>;
    message?: string;
  };
}

/** What Git can do for a folder. */
export type GitState = "ready" | "no_commits" | "none";

/** Attachments live in their own table, so the task body never holds them. */
export interface Task extends Omit<Start, "attachments"> {
  title: string;
  /** Excerpts from tasks started before attachments. New tasks have none. */
  context?: string[];
  id: string;
  owner: string;
  /** Who started the task, and so sent its first message. */
  created_by: Sender;
  status: Status;
  /** Limits raised after this turn stopped at a budget. */
  budget_raised_for_turn?: {
    turn: number;
    cost?: true;
    runtime?: true;
  };
  waiting_reason?: string;
  created_at: string;
  updated_at: string;
  started_at?: string;
  /** Start of the run in progress; `runtime_ms` only counts finished runs. */
  run_started_at?: string;
  /** When the latest turn ended. */
  completed_at?: string;
  workspace?: string;
  workspace_removed?: true;
  branch_deleted?: true;
  /** Absent when the repository had no commit as the task started. */
  base_commit?: string;
  /** The workspace had no Git work tree when the latest turn started. */
  no_git?: true;
  /** Why a saved worktree default couldn't apply to this writing task. */
  workspace_fallback?: "no_git" | "no_commits";
  /** The task worktree branch. */
  branch?: string;

  /** Private checkpoint for the current service turn. */
  execution?: {
    turn: number;
    owner: string;
    sent_before: number;
    deadline: number | null;
    runtime_expired?: true;
    /** The root reply and turn end are durable while descendants still own this execution. */
    root_finished?: true;
    inputs?: ExecutionInput[];
    wrap_up?: WrapUp;
    state?: Record<string, unknown>;
  };
  /** A user decision keyed by the original message ID. */
  steer_decisions?: Record<string, { resend: boolean; submission_id?: string }>;
  next_submission_id?: string;
  /** Input held until the user retries the original prompt or reattaches its turn. */
  retry_pending?: true;
  /** A headless start found no native trust decision for this folder. */
  folder_trust_pending?: true;
  session_id?: string;
  session_owner?: string;
  session_state_ref?: string;
  /** Last confirmed native tree, retained across cleanup failures. */
  session_deletion_version?: string;
  /**
   * The session's cumulative cost the provider last reported, which a
   * resumed session's next report includes.
   */
  session_cost_usd?: number;
  /** Raw failure details, when available. Known codes supply their display text. */
  error?: string;
  /** Machine-readable turn failure, independent of the displayed message. */
  error_code?: string;
  pending_input?: {
    id: string;
    tool: string;
    kind: "question" | "permission";
    presentation?: InputPresentation;
    required_decider?: "user" | "parent_agent";
    input: Record<string, unknown>;
  };
  /** A copy of its profile's custom instructions when the task started. */
  profile_instructions?: string;
  /**
   * How many of the task's stored messages the worker's session has received;
   * a resumed session gets only the rest.
   */
  instructions_sent: number;
  /**
   * Steers sent into the running turn that it hasn't taken yet. One the turn
   * ends without taking moves to the front of the queue.
   */
  pending_steers: TaskMessage[];
  /** Messages that each start a turn of their own, in order. */
  queue: QueuedMessage[];
  /** An interrupt or failure paused the queue; the next message sent resumes it. */
  queue_paused?: boolean;
  /**
   * The latest messages removed from the queue, newest last, kept for the
   * user's undo. Task reads leave them out.
   */
  removed_queue?: QueuedMessage[];
  /** The worker's plan for the running turn. */
  plan?: TaskPlan;
  /** How many visuals the worker has shown, which numbers the next one. */
  visuals?: number;
  /** The number of turns started, the current one included. */
  turn: number;
  /** Sum of the finished turns' run times. */
  runtime_ms: number;
  cost_usd?: number;
}

/** A task without its context, as the panel lists it. */
export type TaskView = Omit<Task, "context">;

export function pendingInputKind(input: { kind: "question" | "permission" }) {
  return input.kind;
}
