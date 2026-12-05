import { dirname, join } from "node:path";

import { inspectProcessIdentity } from "../../../../core/service/platform/service/process-info.ts";

export function shutdownReceipt(endpoint: string) {
  return join(dirname(endpoint), "shutdown-requested");
}

/** Match the saved PID to the nonce in its native listener arguments. */
export function verifyListener(endpoint: string, pid: number) {
  const owner = inspectProcessIdentity(pid);

  if (
    !owner ||
    !(owner.commandLine + " ").includes(
      " app-server --listen unix://" + endpoint + " ",
    )
  ) {
    throw new Error("The Codex process no longer matches the saved listener.");
  }
}
