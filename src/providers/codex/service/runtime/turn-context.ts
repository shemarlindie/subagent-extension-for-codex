import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { AppServerClient } from "./app-server-client.ts";
import type { ExecutionState } from "./task-server.ts";

/** The task service creates a checkpoint for every recoverable provider turn. */
export type CodexContext = RunContext & {
  execution: NonNullable<RunContext["execution"]>;
};

export function requireCheckpoint(
  ctx: RunContext,
): asserts ctx is CodexContext {
  if (!ctx.execution) throw new Error("Missing execution checkpoint.");
}

export interface ConnectedTurn {
  client: AppServerClient;
  ctx: CodexContext;
  state: ExecutionState;
}

/** Publish the change to the live worker only once its checkpoint and effects commit. */
export function updateTurn(
  { ctx, state }: Pick<ConnectedTurn, "ctx" | "state">,
  changes: Partial<ExecutionState>,
  record?: () => void,
) {
  ctx.execution.save({ ...state, ...changes }, record);
  Object.assign(state, changes);
}
