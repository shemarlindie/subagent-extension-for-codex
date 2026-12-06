import type { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { PermissionProfile } from "../../shared/settings.ts";
import type { tokenCounts } from "../../shared/usage.ts";
import type { AppServerClient } from "./app-server-client.ts";
import type { PatchFile } from "./file-approvals.ts";

/** The task service gives every Codex turn an execution checkpoint. */
export type CodexContext = RunContext & {
  execution: NonNullable<RunContext["execution"]>;
};

export function requireCheckpoint(
  ctx: RunContext,
): asserts ctx is CodexContext {
  if (!ctx.execution) throw new Error("Missing execution checkpoint.");
}

type TokenCounts = z.infer<typeof tokenCounts>;

/** What one Codex turn tracks while its server runs. */
export interface ExecutionState {
  policy: {
    model: string;
    effective?: {
      approvalPolicy: "never" | "on-request";
      approvalsReviewer: "user" | "auto_review";
      permissions: string;
      mode: PermissionProfile;
      model: string;
      effort?: string;
      subagents: boolean;
    };
  };
  patches?: Record<string, PatchFile[]>;
  usage?: TokenCounts;
  compaction?: { id: string; tokens: { before: number; after: number } };
  baseline?: TokenCounts;
  started?: string[];
  observed: string[];
  outcome?: {
    status: string;
    completedAt?: number;
    error?: string;
    reply: string;
  };
  retained?: {
    rootTurns: Record<string, number>;
    children: string[];
    retiring?: true;
  };
  missingHistory?: true;
  manualCompact?: true;
  promptId: string;
  threadId?: string;
  turnId?: string;
  dispatched: boolean;
  dispatchedAt?: number;
}

export interface ConnectedTurn {
  client: AppServerClient;
  ctx: CodexContext;
  state: ExecutionState;
}
