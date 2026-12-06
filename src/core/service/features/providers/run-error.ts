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

/** The worker exited without a clean shutdown, so a command may still run. */
export class ExecutionLost extends RunError {
  constructor(details: string) {
    super("execution_lost", details);
  }
}
