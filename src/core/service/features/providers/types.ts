import type { StructuredPatchHunk as Hunk } from "diff";

import type { ProviderAbout } from "../../../shared/about/types.ts";
import type {
  EventEmitter,
  OpaqueEventEmitter,
} from "../../../shared/events/event-types.ts";
import type { ProviderMetadata } from "../../../shared/providers/metadata.ts";
import type { SessionOptionKey } from "../../../shared/providers/options.ts";
import type { PlanUsage } from "../../../shared/providers/plan-usage.ts";
import type {
  Capabilities,
  ModelChoice,
  ProviderCommand,
  ProviderPolicy,
  ProviderReadiness,
  SessionDeletionStatus,
} from "../../../shared/providers/types.ts";
import type { SettingsValues } from "../../../shared/settings/settings-schema.ts";
import type {
  ExecutionInput,
  InputPresentation,
  Task,
} from "../../../shared/tasks/model.ts";
import type { PlanStep } from "../../../shared/tasks/plan-contract.ts";
import type { WrapUp } from "../../../shared/tasks/wrap-up-contract.ts";
import type { CheckOptions } from "./cached-read.ts";
import type { ProviderFolderTrust } from "./folder-trust.ts";
import type { ProviderTaskPolicy } from "./task-policy.ts";

/** A message sent into a running turn. */
export interface Steer {
  id: string;
  text: string;
}

export interface FileEdit {
  path: string;
  hunks: Hunk[];
  created?: true;
  deleted?: true;
  source: "tool" | "command";
}

export interface RunContext {
  /** Name of the lone command selected for a continuing session. */
  command?: string;
  /** Commits the provider's execution identity before native dispatch. */
  execution?: {
    submissionId?: string;
    save(state: Record<string, unknown>, record?: () => void): void;
    active(): void;
    closeSteers(): void;
    /** True if this steer can be submitted, false if it was previously attempted. */
    submitting(id: string): boolean;
    rejected(id: string): void;
    /** Publish the successful root once while descendants retain this execution. */
    publishRoot(output: TurnOutput, completedAt: number): void;
    /** Atomically take the next queued message and checkpoint its native submission identity. */
    nextRoot<T extends Record<string, unknown>>(
      prepare: (submissionId: string) => T,
    ): { state: T; submission: { text: string; command?: string } } | undefined;
    terminal(completedAt: number | undefined): void;
  };
  /** Records a tool edit durably in the task and latest turn. */
  fileChanged(edit: FileEdit, turn?: number): void;
  /** Reports an edit whose diff could not be captured. */
  editUnrecorded(
    path?: string,
    source?: FileEdit["source"],
    turn?: number,
  ): void;
  task: Task;
  /**
   * The real path of the task's attachment folder, which the worker reads
   * and must not change. Task control supplies the path before the folder exists.
   */
  attachments: string;
  /** Aborted to interrupt the turn, which then ends as interrupted. */
  signal: AbortSignal;
  /**
   * Registers where steers go while the turn runs. Control sends each one
   * there, including any sent before the provider registered; the sink
   * returns false when the turn can't take it any more, as it ends.
   */
  acceptSteers(sink: (steer: Steer) => boolean): void;
  /** Reports that the turn ended without sending its prompt, so the next one sends it. */
  promptHeld(): void;
  /** Reports that the turn took a steer. One it never takes is left over. */
  steerTaken(id: string): void;
  /**
   * Saves the worker's plan on the task and records it. `changed` lists the
   * steps whose status changed when the contents match the previous plan's.
   * An empty list clears the plan.
   */
  planUpdated(steps: PlanStep[], changed?: number[]): void;
  /**
   * Shows a visual in Chat and returns its number. With `replaces`, the new
   * version takes that visual's place and number. Throws for code over
   * `MAX_VISUAL_CODE` or a number the task hasn't shown.
   */
  visualShown(title: string, code: string, replaces?: number): number;
  /**
   * Holds the worker's wrap-up for the turn's reply and checks off the plan.
   * A later call replaces it, and a steer taken after it drops it. Throws for
   * a wrap-up that breaks the field rules.
   */
  wrappedUp(wrapUp: WrapUp): void;
  /**
   * Streams text as the worker writes a message, before the message itself
   * is emitted. Deltas aren't stored.
   */
  delta(messageId: string, text: string): void;
  /** Emits a known project event while retaining provider-specific typed fields. */
  emit: EventEmitter;
  /** Explicit escape path for provider-owned or future event names. */
  emitOpaque: OpaqueEventEmitter;
  session: (id: string, stateRef?: string) => void;
  /**
   * Stores a value the session reports under `provider_options.<id>.<key>`,
   * replacing the earlier one.
   */
  sessionOption(
    key: SessionOptionKey,
    value: Record<string, unknown> | undefined,
  ): void;
  input: (
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    presentation?: InputPresentation,
    replay?: Pick<ExecutionInput, "key" | "required_decider">,
  ) => Promise<{
    approved: boolean;
    input?: Record<string, unknown>;
    message?: string;
  }>;
}

/** What a successful turn returns: the worker's reply, in plain text or Markdown. */
export interface TurnOutput {
  reply: string;
  /** The reply is what a command such as /compact printed. */
  commandOutput?: true;
}

export interface PlanUsageReader {
  /**
   * The last value read: undefined before the first read, null when no plan
   * limits apply. A missing or old value starts a read.
   */
  current(settings?: SettingsValues): PlanUsage | null | undefined;
  /** Reads for a user, more often than `current` would. Resolves once read. */
  refreshNow(settings?: SettingsValues): Promise<void>;
  /** Calls `listener` after each successful read. */
  watch(listener: () => void): void;
}

export interface Provider {
  id: string;
  capabilities: Capabilities;
  metadata?: ProviderMetadata;
  about?(refresh: boolean): Promise<ProviderAbout>;
  folderTrust?: ProviderFolderTrust;
  taskPolicy: ProviderTaskPolicy;
  /** Checks the local runtime the provider launches; auth and network failures surface later. */
  readiness?(
    options?: CheckOptions,
    repository?: string,
  ): Promise<ProviderReadiness>;
  /**
   * The models a session offers. `repository` is an approved project folder
   * whose own settings apply. Without one, settings outside any project do.
   */
  models?(
    settings?: SettingsValues,
    repository?: string,
    refresh?: boolean,
  ): Promise<ModelChoice[]>;
  /** What managed policy limits for new tasks. Nothing means nothing known. */
  policy?(
    settings?: SettingsValues,
    repository?: string,
  ): Promise<ProviderPolicy | undefined>;
  /** The task’s slash commands. Providers can cache suggestions and check sends against current policy. */
  commands?(
    task: Task,
    purpose?: "suggest" | "send",
  ): Promise<ProviderCommand[]>;
  /** The signed-in account's plan usage. */
  planUsage?: PlanUsageReader;
  run(context: RunContext, prompt: string): Promise<TurnOutput>;
  /** Reattaches an existing service turn without submitting its prompt again. */
  recover?(
    context: RunContext,
    state: Record<string, unknown>,
  ): Promise<TurnOutput>;
  /**
   * Retire a held execution after verifying ownership. Mark the shutdown request
   * durably before signalling. Rechecks must be safe across service restarts.
   */
  abandon?(
    state: Record<string, unknown>,
    shutdownRequested: boolean,
    requestShutdown: (signal: () => Promise<void>) => Promise<void>,
  ): Promise<void>;
  /** Deletes the provider-side session a task ran in; one already gone is not an error. */
  deleteSession?(task: Task, expectedVersion?: string): Promise<void>;
  /** A native whole-tree delete requires a stopped execution and explicit tree consent. */
  sessionDeletionScope?: "tree";
  /** Checks whether this task's provider session has a known cleanup location. */
  sessionDeletionStatus?(task: Task): Promise<SessionDeletionStatus>;
  /** Archives or unarchives the provider-side session a task ran in. */
  setSessionArchived?(task: Task, archived: boolean): Promise<void>;
  close?(): Promise<void>;
}
