import { readFile, readlink, realpath } from "node:fs/promises";
import { join } from "node:path";

import { exec } from "./live-codex-package.mjs";

/** A process's working folder, or undefined once it exits. */
async function workingFolder(pid) {
  if (process.platform === "linux") {
    return readlink(`/proc/${pid}/cwd`).catch(() => undefined);
  }

  const { stdout } = await exec("lsof", [
    "-a",
    "-p",
    String(pid),
    "-d",
    "cwd",
    "-Fn",
  ]).catch(() => ({ stdout: "" }));

  return stdout
    .split("\n")
    .find((line) => line.startsWith("n"))
    ?.slice(1);
}

/**
 * The PID of a Codex app server the service runs in `folder`. A task's
 * server is the only one started in its worktree.
 */
export async function taskServer(service, folder) {
  const parent = Number(
    await readFile(join(service.data, "service.pid"), "utf8"),
  );

  const target = await realpath(folder);

  const { stdout } = await exec("ps", ["-ww", "-axo", "pid=,ppid=,args="], {
    maxBuffer: 16 * 1024 * 1024,
  });

  for (const line of stdout.split("\n")) {
    const [pid, ppid, ...args] = line.trim().split(/\s+/);

    if (
      Number(ppid) === parent &&
      args.includes("app-server") &&
      (await workingFolder(pid)) === target
    ) {
      return Number(pid);
    }
  }
}
