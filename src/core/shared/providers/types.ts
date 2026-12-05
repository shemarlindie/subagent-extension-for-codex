import { reasoningLevels } from "../tasks/reasoning.ts";

export interface Capabilities {
  interrupt: boolean;
  session_continue: boolean;
  session_state_portable: boolean;
  interactive_input: boolean;
  worktree: boolean;
  cost_budget: boolean;
  runtime_budget: boolean;
  token_budget: boolean;
  subagents: boolean;
  parallel_subagents: boolean;
  dynamic_subagents: boolean;
  /** Runs a message that starts with `/name` as a command, in a turn of its own. */
  slash_commands: boolean;
}

export interface ModelChoice {
  value: string;
  /** The full model ID an alias stands for. */
  resolvedModel?: string;
  displayName: string;
  description: string;
  supportsEffort?: boolean;
  supportedEffortLevels?: (typeof reasoningLevels)[number][];
  /** The reasoning this model runs by default, when the provider reports it. */
  resolvedEffort?: string;
}

/** A slash command a task's session offers. */
export interface ProviderCommand {
  name: string;
  description: string;
  /** What the command takes after its name, such as `<file>`, or empty. */
  argument_hint: string;
  aliases: string[];
  /** True for the provider's own commands, and false for skills and plugins. */
  builtin: boolean;
}

/** Whether a provider can start work. */
export interface ProviderReadiness {
  ready: boolean;
  /** What is wrong and how to fix it, when not ready. */
  message?: string;
  /** Facts for diagnostics, such as the executable path and version. */
  details: Record<string, string>;
  /**
   * When the provider's stored sign-in ends, as an ISO 8601 instant, from the
   * latest run that reported it. Absent when unknown, such as for an API key.
   */
  credential_expires_at?: string;
}

/** Discovery details included when a task worker is checked. */
export type WorkerStatus = {
  readiness?: ProviderReadiness;
  models?: ModelChoice[];
  policy?: ProviderPolicy;
  model_discovery_error?: string;
};

export type {
  SessionDeletionResource,
  SessionDeletionStatus,
} from "./session-deletion-contract.ts";

/**
 * What policy limits for new tasks, in terms the panel can show. Absent means
 * nothing known, never that policy allows everything, so tasks are
 * still checked as they run.
 */
export interface ProviderPolicy {
  /** Whether the provider reports managed settings. */
  managed: boolean;
  /** Where the provider reports the managed policy came from. */
  source?: "console" | "device";
  /** Permission modes ruled out, each with the reason to show. */
  blocked: {
    value: string;
    reason: string;
    /** The mode this worker can use when the saved choice is blocked. */
    fallback?: string;
  }[];
  /** The model allowlist, for checking typed model IDs. */
  available_models?: string[];
  available_models_match?: "prefix" | "exact";
  /** The model new tasks run by default, when policy sets it. */
  default_model?: { id: string; name: string };
  /** The reasoning new tasks run by default, when policy sets it. */
  default_effort?: string;
  /** Each model's own default reasoning, by model name, in place of `default_effort`. */
  model_default_effort?: Record<string, string>;
  /** The highest reasoning policy allows, unless a model has its own. */
  max_effort?: string;
  /** Each model's own highest reasoning, by model name, in place of `max_effort`. */
  model_max_effort?: Record<string, string>;
  /** How managed requirements constrain the child-agent setting. */
  subagents?: "required" | "disabled";
  /** Approval prompts are denied without asking anyone. */
  prompts_denied?: boolean;
  /** Other active policy, as plain-language rows for Settings. */
  notes: { label: string; detail: string }[];
}
