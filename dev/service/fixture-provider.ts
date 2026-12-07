import { setTimeout } from "node:timers/promises";

import { RunError } from "../../src/core/service/features/providers/run-error.ts";
import type { ProviderTaskPolicy } from "../../src/core/service/features/providers/task-policy.ts";
import type {
  Provider,
  RunContext,
  TurnOutput,
} from "../../src/core/service/features/providers/types.ts";
import type { ProviderMetadata } from "../../src/core/shared/providers/metadata.ts";
import type {
  ModelChoice,
  ProviderReadiness,
  SessionDeletionStatus,
} from "../../src/core/shared/providers/types.ts";
import type { Task } from "../../src/core/shared/tasks/model.ts";
import {
  cloneFixtureModel,
  createFixtureProviderMetadata,
  fixtureCommands,
  fixtureModels,
  fixtureProviderCapabilities,
} from "./fixture-provider-metadata.ts";
import { fixtureTaskPolicy } from "./fixture-provider-policy.ts";
import {
  runFixtureTurn,
  type FixtureProviderRunState,
} from "./fixture-provider-runner.ts";

export interface FixtureProviderOptions {
  readiness?: "ready" | "unavailable" | "error";
  readinessDelayMs?: number;
  models?: "default" | "empty" | "error" | "error-once";
  modelsDelayMs?: number;
  modelChoices?: ModelChoice[];
  deleteSessionError?: boolean;
  sessionDeletionUnavailable?: boolean;
  closeError?: boolean;
  /** Managed policy as discovery would report it, read each time it's needed. */
  policy?: Provider["policy"];
  /** Defaults for incidental execution. Explicit wait/pace markers win. */
  turnDelayMs?: number;
  replyPaceMs?: number;
  /** Before taking steers, replacing the short slow/late timing windows. */
  beforeReply?: (context: RunContext) => Promise<void>;
  /** Hold a streaming boundary without relying on elapsed time. */
  beforeReplyChunk?: (context: RunContext, index: number) => Promise<void>;
}

/**
 * A development-only worker that makes no model calls, for the demo service
 * (dev/service/demo-service.ts) and tests. It is outside src/, so it never ships.
 */
export class FixtureProvider implements Provider {
  id = "fixture";
  metadata: ProviderMetadata = createFixtureProviderMetadata();
  capabilities = { ...fixtureProviderCapabilities };
  policy?: Provider["policy"];

  private runState: FixtureProviderRunState = {
    sessions: new Map(),
    sessionStateTasks: new Set(),
  };

  taskPolicy: ProviderTaskPolicy;
  private modelsMode: NonNullable<FixtureProviderOptions["models"]>;
  private readinessMode: NonNullable<FixtureProviderOptions["readiness"]>;
  private readinessDelayMs: number;
  private modelsDelayMs: number;
  private modelChoices: ModelChoice[];
  private modelFailurePending: boolean;
  private deleteSessionError: boolean;
  private closeError: boolean;
  private runOptions: FixtureProviderOptions;

  constructor(options: FixtureProviderOptions = {}) {
    this.runOptions = { ...options };
    if (options.policy) this.policy = options.policy;
    this.modelsMode = options.models ?? "default";
    this.readinessMode = options.readiness ?? "ready";
    this.readinessDelayMs = Math.max(0, options.readinessDelayMs ?? 0);
    this.modelsDelayMs = Math.max(0, options.modelsDelayMs ?? 0);

    this.modelChoices = (options.modelChoices ?? fixtureModels).map(
      cloneFixtureModel,
    );

    this.modelFailurePending = this.modelsMode === "error-once";
    this.deleteSessionError = options.deleteSessionError ?? false;
    this.closeError = options.closeError ?? false;

    this.taskPolicy = {
      ...fixtureTaskPolicy,
      validateSession: async (task) => {
        const session = task.session_id
          ? this.runState.sessions.get(task.session_id)
          : undefined;

        if (!session || session.stateRef !== task.session_state_ref) {
          throw new RunError(
            "session_missing",
            "Fixture session is unavailable in this service process",
          );
        }

        // Like a transcript that becomes readable again, it fails only once.
        if (session.unreadable) {
          delete session.unreadable;

          throw new Error(
            `EACCES: permission denied, access '${task.session_state_ref}'`,
          );
        }
      },
    };
  }

  async about() {
    return {
      displayName: this.metadata.displayName,
      cliName: "Fixture",
      readiness: await this.readiness(),
    };
  }

  async readiness(): Promise<ProviderReadiness> {
    if (this.readinessDelayMs) await setTimeout(this.readinessDelayMs);

    if (this.readinessMode === "error") {
      throw new Error("Fixture readiness check failed.");
    }

    if (this.readinessMode === "unavailable") {
      return {
        ready: false,
        message: "Fixture readiness was configured as unavailable.",
        details: { runtime: "fixture", configured: "unavailable" },
      };
    }

    return {
      ready: true,
      details: { runtime: "fixture", model_calls: "none" },
    };
  }

  async models() {
    if (this.modelsDelayMs) await setTimeout(this.modelsDelayMs);

    if (this.modelsMode === "error") {
      throw new Error("Fixture model discovery failed.");
    }

    if (this.modelsMode === "error-once" && this.modelFailurePending) {
      this.modelFailurePending = false;
      throw new Error("Fixture model discovery failed once.");
    }

    if (this.modelsMode === "empty") return [];

    return this.modelChoices.map(cloneFixtureModel);
  }

  async commands() {
    return fixtureCommands.map((command) => ({ ...command }));
  }

  async sessionDeletionStatus(task: Task): Promise<SessionDeletionStatus> {
    const session = task.session_id
      ? this.runState.sessions.get(task.session_id)
      : undefined;

    if (
      this.runOptions.sessionDeletionUnavailable ||
      !session ||
      session.stateRef !== task.session_state_ref
    ) {
      return {
        available: false,
        message: "The session location could not be verified.",
      };
    }

    return {
      available: true,
      resources: [{ path: session.stateRef, kind: "file" }],
      version: JSON.stringify([task.session_id, session.stateRef]),
    };
  }

  async deleteSession(task: Task, expectedVersion?: string) {
    if (
      expectedVersion &&
      expectedVersion !== (await this.sessionDeletionStatus(task)).version
    ) {
      throw new Error(
        "Fixture session changed. Review the deletion details again.",
      );
    }

    if (this.deleteSessionError) {
      throw new Error("Fixture session deletion failed.");
    }

    if (task.session_id) this.runState.sessions.delete(task.session_id);
    this.runState.sessionStateTasks.delete(task.id);
  }

  async close() {
    if (this.closeError) throw new Error("Fixture provider close failed.");
    this.runState.sessions.clear();
    this.runState.sessionStateTasks.clear();
  }

  async run(c: RunContext, prompt: string): Promise<TurnOutput> {
    return runFixtureTurn(c, prompt, this.runState, this.runOptions);
  }
}
