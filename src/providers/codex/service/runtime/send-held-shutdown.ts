import { closeSync, openSync, unlinkSync } from "node:fs";

import { shutdownReceipt, verifyListener } from "./held-shutdown.ts";

/** Claim the shutdown request once, independently of the service that started it. */
function request(endpoint: string, pid: number) {
  const receipt = shutdownReceipt(endpoint);

  try {
    closeSync(openSync(receipt, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }

  try {
    verifyListener(endpoint, pid);
    process.kill(pid, "SIGTERM");
  } catch (error) {
    unlinkSync(receipt);
    throw error;
  }
}

try {
  request(process.argv[2] ?? "", Number(process.argv[3]));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
