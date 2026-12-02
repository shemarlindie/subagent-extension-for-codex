import { execFile, type ChildProcess } from "node:child_process";
import { mkdir, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { promisify } from "node:util";

import { z } from "zod";

import { within } from "./protocol-timeout.ts";

export const bubblewrap = "/usr/bin/bwrap";
const execute = promisify(execFile);

export interface LinuxTaskFiles {
  data: string;
  taskId: string;
  attachments: string;
  worktree: boolean;
}

/** Confirm that the service user can create the mount namespace and private terminal devices. */
export async function checkLinuxTaskView(env: NodeJS.ProcessEnv) {
  try {
    await execute(
      bubblewrap,
      ["--ro-bind", "/", "/", "--dev", "/dev", "--", "/bin/true"],
      {
        env,
        timeout: 3000,
      },
    );
  } catch {
    throw new Error(
      "The Linux Codex worker needs a working system bubblewrap. Install /usr/bin/bwrap and enable its user namespace profile, then recheck.",
    );
  }
}

/** Expose this task's files at their stored paths while masking the rest of the service directory. */
export async function linuxTaskView(
  files: LinuxTaskFiles,
  workspace: string,
  endpoint: string,
) {
  const data = await realpath(files.data);
  const attachments = join(data, "attachments", files.taskId);

  if (
    basename(files.attachments) !== files.taskId ||
    (await realpath(dirname(files.attachments))) !== dirname(attachments)
  ) {
    throw new Error("Unexpected task attachment path.");
  }

  // Bind the directory before the first turn so a retained worker sees later uploads.
  await mkdir(attachments, { mode: 0o700, recursive: true });

  if ((await realpath(attachments)) !== attachments) {
    throw new Error("The task attachment folder is linked.");
  }

  const args = [
    "--bind",
    "/",
    "/",
    "--dev",
    "/dev",
    "--tmpfs",
    data,
    "--ro-bind",
    attachments,
    attachments,
  ];

  if (files.worktree) {
    const expected = join(data, "worktrees", basename(workspace));

    if ((await realpath(workspace)) !== expected) {
      throw new Error(
        "The task worktree is outside the managed worktrees directory.",
      );
    }

    args.push("--bind", expected, expected);
  }

  const endpointDir = dirname(endpoint);
  const socket = join(data, "codex-workers", basename(endpointDir));

  if ((await realpath(endpointDir)) !== socket) {
    throw new Error("The task socket folder is linked.");
  }

  args.push(
    "--bind",
    socket,
    socket,
    "--remount-ro",
    data,
    "--chdir",
    workspace,
    "--info-fd",
    "3",
    "--",
  );

  return args;
}

/** Bubblewrap reports the native PID before exec. The private socket must then confirm it. */
export async function linuxWorkerPid(supervisor: ChildProcess) {
  const info = supervisor.stdio[3];

  try {
    if (!(info instanceof Readable)) {
      throw new Error("Missing bubblewrap status pipe.");
    }

    const report = await within(
      text(info),
      "Linux worker startup timed out.",
      5000,
    );

    return z
      .object({ "child-pid": z.number().int().gt(1) })
      .parse(JSON.parse(report))["child-pid"];
  } catch (cause) {
    // The newly spawned detached group belongs to this launch. Its native PID is still unverified.
    if (
      supervisor.pid &&
      supervisor.exitCode === null &&
      supervisor.signalCode === null
    ) {
      try {
        process.kill(-supervisor.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }

    throw new Error(
      "Bubblewrap could not start the Linux task filesystem. Check the service data and workspace paths.",
      { cause },
    );
  }
}
