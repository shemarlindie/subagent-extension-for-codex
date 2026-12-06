import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { AppServerClient } from "./app-server-client.ts";
import type { ExecutionState } from "./task-server.ts";

/** The task service gives every Codex turn an execution checkpoint. */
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
