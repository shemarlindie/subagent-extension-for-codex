import assert from "node:assert/strict";
import { readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  inspectProcessIdentity,
  isProcessRunning,
} from "../src/core/service/platform/service/process-info.ts";
import { exec, until } from "./live-codex-package.mjs";

/** Look up this turn's endpoint, even while discovery owns another socket. */
export async function taskServer(service, id) {
  const db = new DatabaseSync(join(service.data, "service.sqlite"), {
    readOnly: true,
  });

  let owner;

  try {
    const row = db.prepare("SELECT body FROM tasks WHERE id = ?").get(id);
    owner = JSON.parse(row.body).execution?.state?.owner;
  } finally {
    db.close();
  }

  if (!owner?.pid) return;

  const endpoint = join(
    service.data,
    "codex-workers",
    owner.key,
    "worker.sock",
  );

  const file = await stat(endpoint).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });

  if (!file?.isSocket()) return;
  assert.equal((await stat(dirname(endpoint))).mode & 0o077, 0);

  return { pid: owner.pid, endpoint };
}

/** Recheck the exact native listener before signaling a disposable worker. */
export function signalServer(pid, endpoint, signal) {
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  const identity = inspectProcessIdentity(pid);

  if (!identity) {
    assert.ok(
      !isProcessRunning(pid),
      "Could not identify a live disposable worker",
    );

    return false;
  }

  assert.ok(
    (identity.commandLine + " ").includes(
      " app-server --listen unix://" + endpoint + " ",
    ),
    "Native process no longer owns this endpoint",
  );

  process.kill(pid, signal);

  return true;
}

/** A service forced to exit can leave its detached CLI alive. Retire it before removing its workspace. */
export async function stopRemainingServers(service) {
  const root = join(service.data, "codex-workers");

  const dirs = await readdir(root).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });

  if (!dirs.length) return;

  const { stdout } = await exec("ps", ["-ww", "-axo", "pid=,args="], {
    maxBuffer: 16 * 1024 * 1024,
  });

  const lines = stdout.split("\n");

  for (const dir of dirs) {
    const endpoint = join(root, dir, "worker.sock");
    const marker = " app-server --listen unix://" + endpoint + " ";

    for (const row of lines.filter((line) => (line + " ").includes(marker))) {
      const pid = Number.parseInt(row.trim(), 10);

      if (signalServer(pid, endpoint, "SIGTERM")) {
        await until("disposable worker to exit", () => !isProcessRunning(pid));
      }
    }
  }
}
