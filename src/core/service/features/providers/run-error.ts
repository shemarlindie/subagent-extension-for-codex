import type { TurnOutput } from "./types.ts";

/** A turn failure with a code and optional raw provider details. */
export class RunError extends Error {
  override name = "RunError";

  constructor(
    readonly code: string,
    details = "",
  ) {
    super(details);
  }
}

/** A proven native reply survives loss of the process that produced it. */
export class ExecutionLost extends RunError {
  constructor(
    details: string,
    readonly completed?: TurnOutput,
  ) {
    super("execution_lost", details);
  }
}
