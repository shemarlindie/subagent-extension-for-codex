import { spawn } from "node:child_process";
import { once } from "node:events";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { inspectProcessIdentity } from "../../../../core/service/platform/service/process-info.ts";
import { packagePath } from "../../../../core/service/platform/service/runtime.ts";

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

/** A detached sender can finish recording and signalling if the service exits. */
export async function requestHeldShutdown(endpoint: string, pid: number) {
  const entry = import.meta.url.endsWith(".ts")
    ? fileURLToPath(new URL("./send-held-shutdown.ts", import.meta.url))
    : packagePath("dist", "bundle", "send-held-shutdown.js");

  const child = spawn(process.execPath, [entry, endpoint, String(pid)], {
    detached: true,
    stdio: ["ignore", "ignore", "pipe"],
  });

  const [[code], detail] = await Promise.all([
    once(child, "close"),
    text(child.stderr),
  ]);

  if (code !== 0) {
    throw new Error(detail.trim() || "Codex shutdown could not be requested.");
  }
}
