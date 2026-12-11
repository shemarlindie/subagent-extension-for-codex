import {
  mkdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { isProcessRunning } from "./process-info.ts";

/** How long to wait for another launcher to finish replacing a stale lock. */
const RECLAIM_WAIT_MS = 2000;

const activeLeases = new Set<string>();

export class ExistingServiceError extends Error {
  constructor(
    readonly pid: number,
    readonly lockFile: string,
  ) {
    super("A live service already owns this data directory");
    this.name = "ExistingServiceError";
  }
}

/** Creates the lock file for this process. Returns false when one exists. */
function writeLock(file: string) {
  try {
    writeFileSync(file, String(process.pid), { flag: "wx", mode: 0o600 });

    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;

    return false;
  }
}

/** The lock file's text, or an empty string once its owner removes it. */
function readLock(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;

    return "";
  }
}

/**
 * Removes the lock a dead process left, unless another launcher replaced it.
 * Returns false while another launcher is removing it.
 */
function removeStaleLock(file: string, stale: string, reclaim: string) {
  try {
    mkdirSync(reclaim, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;

    return false;
  }

  try {
    // Recheck after exclusive reclamation: another launcher may already own it.
    if (readLock(file) === stale) unlinkSync(file);
  } finally {
    rmdirSync(reclaim);
  }

  return true;
}

/**
 * Takes the lock that lets one service own a data directory. Restart recovery
 * must never race a live worker. Launchers that start together wait for the
 * one replacing a stale lock, then find it running.
 */
export async function lease(data: string) {
  const file = join(data, "service.pid");
  const reclaim = join(data, "service-reclaim.lock");
  const deadline = Date.now() + RECLAIM_WAIT_MS;

  while (!writeLock(file)) {
    const recorded = readLock(file);
    const expired = Date.now() >= deadline;

    // The lock is empty for a moment while another launcher replaces it.
    if (recorded || expired) {
      const pid = Number(recorded);

      if (!Number.isSafeInteger(pid) || pid <= 0) {
        throw new Error("Invalid service lock; inspect before removing");
      }

      const staleSelfPid = pid === process.pid && !activeLeases.has(file);

      if (!staleSelfPid && isProcessRunning(pid)) {
        throw new ExistingServiceError(pid, file);
      }

      if (removeStaleLock(file, recorded, reclaim)) continue;

      if (expired) {
        throw new Error(
          `Another launcher is still reclaiming the service lock. If none is running, remove ${reclaim}`,
        );
      }
    }

    await setTimeout(20);
  }

  activeLeases.add(file);

  return () => {
    try {
      if (readLock(file) === String(process.pid)) unlinkSync(file);
    } finally {
      activeLeases.delete(file);
    }
  };
}
