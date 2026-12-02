import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { isProcessRunning } from "../../../../core/service/platform/service/process-info.ts";
import { permissionProfiles } from "../../shared/settings.ts";
import { tokenCounts } from "../../shared/usage.ts";
import { reportingReceipt } from "../reporting/calls.ts";
import { AppServerClient } from "./app-server-client.ts";
import { patchFile } from "./file-approvals.ts";
import {
  bubblewrap,
  linuxTaskView,
  linuxWorkerPid,
  type LinuxTaskFiles,
} from "./linux-task-view.ts";
import { within } from "./protocol-timeout.ts";

export interface LaunchSettings {
  executable: string;
  home: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

const diagnostics = z.object({
  process: z.object({ id: z.number().int().positive() }),
});

const owner = z.object({
  key: z.uuid(),
  pid: z.number().int().positive().optional(),
});

export const executionState = z.object({
  owner,
  policy: z.object({
    model: z.string(),
    permissions: z.string(),
    home: z.string(),
    executable: z.string().optional(),
    isolatedServiceData: z.literal(true).optional(),
    effective: z
      .object({
        approvalPolicy: z.enum(["never", "on-request"]),
        approvalsReviewer: z.enum(["user", "auto_review"]),
        permissions: z.string(),
        mode: z.enum(permissionProfiles),
        model: z.string(),
        effort: z.string().optional(),
        subagents: z.boolean(),
      })
      .optional(),
  }),
  patches: z.record(z.string(), z.array(patchFile)).optional(),
  usage: tokenCounts.optional(),
  compaction: z
    .object({
      id: z.string(),
      tokens: z.object({ before: z.number(), after: z.number() }),
    })
    .optional(),
  baseline: tokenCounts.optional(),
  reports: z.record(z.string(), reportingReceipt).optional(),
  started: z.array(z.string()).optional(),
  observed: z.array(z.string()),
  outcome: z
    .object({
      status: z.string(),
      completedAt: z.number().optional(),
      error: z.string().optional(),
      reply: z.string(),
    })
    .optional(),
  retained: z
    .object({
      rootTurns: z.record(z.string(), z.number().int().positive()),
      children: z.array(z.string()),
      retiring: z.literal(true).optional(),
    })
    .optional(),
  missingHistory: z.literal(true).optional(),
  manualCompact: z.literal(true).optional(),
  promptId: z.string(),
  threadId: z.string().optional(),
  turnId: z.string().optional(),
  dispatched: z.boolean(),
  dispatchedAt: z.number().optional(),
});

export type ExecutionState = z.infer<typeof executionState>;

/** The service-owned endpoint is derived from a nonce, never from worker input. */
export class TaskServer {
  private child?: ChildProcess;
  private exited?: Promise<boolean>;
  readonly endpoint: string;
  constructor(root: string, key: string) {
    this.endpoint = join(root, z.uuid().parse(key), "worker.sock");
  }

  async start(
    settings: LaunchSettings,
    workspace: string,
    view?: LinuxTaskFiles,
  ) {
    const directory = dirname(this.endpoint);
    await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
    await mkdir(directory, { mode: 0o700 });

    try {
      const args = [
        "app-server",
        "--listen",
        "unix://" + this.endpoint,
        ...settings.args,
      ];

      const mounts = view
        ? await linuxTaskView(view, workspace, this.endpoint)
        : undefined;

      const child = spawn(
        mounts ? bubblewrap : settings.executable,
        mounts ? [...mounts, settings.executable, ...args] : args,
        {
          cwd: workspace,
          env: { ...settings.env, CODEX_HOME: settings.home },
          detached: true,
          stdio: mounts ? ["ignore", "ignore", "ignore", "pipe"] : "ignore",
        },
      );

      this.child = child;

      this.exited = new Promise<boolean>((resolve) =>
        child.once("close", (code, signal) =>
          resolve(code === 0 || signal === "SIGTERM"),
        ),
      );

      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("spawn", resolve);
      });

      if (!child.pid) throw new Error("Codex did not start.");

      return mounts ? await linuxWorkerPid(child) : child.pid;
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  async connect(pid?: number) {
    const until = Date.now() + 5000;

    while (!(await realpath(this.endpoint).catch(() => undefined))) {
      if (
        this.child?.exitCode != null ||
        this.child?.signalCode ||
        Date.now() >= until
      ) {
        throw new Error("The task's Codex socket is unavailable.");
      }

      await delay(25);
    }

    const client = await AppServerClient.connect(this.endpoint);

    try {
      const info = diagnostics.parse(
        await client.request("server/diagnostics", {}),
      );

      if (pid !== undefined && info.process.id !== pid) {
        throw new Error("Codex execution owner changed.");
      }

      return client;
    } catch (error) {
      await client.close();
      throw error;
    }
  }

  async retire(pid: number | undefined, client?: AppServerClient) {
    if (this.child) {
      if (
        this.child.exitCode !== null ||
        this.child.signalCode ||
        !this.child.pid
      ) {
        throw new Error("Codex exited before graceful shutdown.");
      }

      // The detached launch group also owns the native worker when bubblewrap is its parent.
      const supervised = this.child.pid !== pid;

      if (supervised) {
        process.kill(-this.child.pid, "SIGTERM");
      } else if (!this.child.kill("SIGTERM")) {
        throw new Error("Codex exited before graceful shutdown.");
      }

      if (this.exited) {
        const graceful = await within(
          this.exited,
          "Codex did not exit after shutdown.",
        );

        if (!graceful) {
          throw new Error("Codex exited unexpectedly during shutdown.");
        }
      }

      if (supervised && pid) await waitForExit(pid);
    } else {
      // Only signal a reattached process after checking its private endpoint again.
      const verified = await this.connect(pid);

      try {
        const info = diagnostics.parse(
          await verified.request("server/diagnostics", {}),
        );

        if (pid !== undefined && info.process.id !== pid) {
          throw new Error("The Codex execution owner changed.");
        }

        process.kill(info.process.id, "SIGTERM");

        await within(
          verified.disconnected,
          "Codex did not close after shutdown.",
        );

        await waitForExit(info.process.id);
      } finally {
        await verified.close();
      }
    }

    await client?.close();
    // The native server removes its alias during shutdown.
    await rmdir(dirname(this.endpoint));
  }
}

/** The socket can disappear before a reattached process finishes exiting. */
export async function waitForExit(pid: number) {
  const until = Date.now() + 10000;

  for (;;) {
    try {
      process.kill(pid, 0);
      if (process.platform === "linux" && !isProcessRunning(pid)) break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // The task server ran as this user. A different user's process reused its PID.
      if (code === "ESRCH" || code === "EPERM") break;
      throw error;
    }

    if (Date.now() >= until) {
      throw new Error("Codex did not exit after shutdown.");
    }

    await delay(25);
  }
}

export async function withTaskServer<T>(
  root: string,
  cwd: string,
  launch: LaunchSettings,
  read: (client: AppServerClient) => Promise<T>,
) {
  const server = new TaskServer(root, randomUUID());
  const pid = await server.start(launch, cwd);
  let client: AppServerClient | undefined;

  try {
    client = await server.connect(pid);

    return await read(client);
  } finally {
    await server.retire(pid, client);
  }
}
