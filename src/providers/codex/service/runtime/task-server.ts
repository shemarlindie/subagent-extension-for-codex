import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { entryAt } from "../../../../core/service/platform/filesystem/entry-at.ts";
import { isProcessRunning } from "../../../../core/service/platform/service/process-info.ts";
import { within } from "../../../../core/service/platform/timeout.ts";
import { permissionProfiles } from "../../shared/settings.ts";
import { tokenCounts } from "../../shared/usage.ts";
import { reportingReceipt } from "../reporting/calls.ts";
import { AppServerClient } from "./app-server-client.ts";
import { patchFile } from "./file-approvals.ts";

export class CodexStartupError extends Error {}

export interface LaunchSettings {
  executable: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

const owner = z.object({
  key: z.uuid(),
  pid: z.number().int().positive().optional(),
});

export const executionState = z.object({
  owner,
  policy: z.object({
    model: z.string(),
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
  /** SIGTERM may have reached the server. Codex forces a stop on a second one. */
  signalled: z.literal(true).optional(),
});

export type ExecutionState = z.infer<typeof executionState>;

/** The service-owned endpoint is derived from a nonce, never from worker input. */
export class TaskServer {
  private child?: ChildProcess;
  /** Present until the first verified connection to a locally launched server. */
  private pendingLaunch?: string;
  readonly endpoint: string;
  constructor(root: string, key: string) {
    this.endpoint = join(root, z.uuid().parse(key), "worker.sock");
  }

  async start(settings: LaunchSettings, workspace: string) {
    const directory = dirname(this.endpoint);
    await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
    await mkdir(directory, { mode: 0o700 });

    this.pendingLaunch = settings.env.CODEX_HOME
      ? `Check CODEX_HOME (${settings.env.CODEX_HOME}) and the CLI configuration. Launch folder: ${workspace}.`
      : `Check the CLI configuration. Launch folder: ${workspace}.`;

    const child = spawn(
      settings.executable,
      ["app-server", "--listen", "unix://" + this.endpoint, ...settings.args],
      {
        cwd: workspace,
        env: settings.env,
        detached: true,
        stdio: "ignore",
      },
    );

    this.child = child;

    try {
      await once(child, "spawn");
    } catch (error) {
      await rmdir(directory);

      if (
        ["ENOENT", "ENOTDIR"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        ) &&
        !(await stat(workspace).catch(() => undefined))?.isDirectory()
      ) {
        throw new CodexStartupError(
          `The Codex launch folder is missing or unavailable: ${workspace}`,
          { cause: error },
        );
      }

      throw error;
    }

    if (!child.pid) throw new Error("Codex did not start.");

    return child.pid;
  }

  /** A locally launched child that exited before it could receive any task work. */
  private get exitedBeforeConnect() {
    return (
      this.pendingLaunch !== undefined &&
      (this.child?.exitCode != null || !!this.child?.signalCode)
    );
  }

  async connect(pid?: number) {
    const until = Date.now() + 5000;

    // The advertised alias may exceed the OS socket path limit.
    let physical: string | undefined;

    while (!(physical = await realpath(this.endpoint).catch(() => undefined))) {
      if (this.exitedBeforeConnect) {
        throw new CodexStartupError(
          "Codex exited before opening its app-server socket. " +
            this.pendingLaunch,
        );
      }

      if (
        this.child?.exitCode != null ||
        this.child?.signalCode ||
        Date.now() >= until
      ) {
        throw new Error("The task's Codex socket is unavailable.");
      }

      await delay(25);
    }

    const client = await AppServerClient.connect(physical, pid);
    this.pendingLaunch = undefined;

    return client;
  }

  /**
   * Stops the server with at most one SIGTERM and waits for a clean exit. A
   * reattached server already `signalled`, or one that removed its alias, is
   * only awaited. A removed socket directory is the durable receipt that
   * retirement finished.
   */
  async retire(
    pid: number | undefined,
    { client, signalled, signalling }: RetireOptions = {},
  ) {
    const directory = dirname(this.endpoint);

    if (this.exitedBeforeConnect) {
      await rm(this.endpoint, { force: true });
      await rmdir(directory);

      return;
    }

    if (this.child) {
      signalling?.();

      if (!this.child.kill("SIGTERM")) {
        throw new Error("Codex exited before graceful shutdown.");
      }

      const [code, signal] = await within(
        once(this.child, "close"),
        "Codex did not exit after shutdown.",
      );

      if (code !== 0 && signal !== "SIGTERM") {
        throw new Error("Codex exited unexpectedly during shutdown.");
      }
    } else if (signalled || !(await entryAt(this.endpoint))) {
      // Another process can reuse the PID once retirement has finished.
      if (!(await entryAt(directory))) return client?.close();
      // Codex removes its alias when it exits cleanly, even on its own.
      if (pid) await waitForExit(pid);
    } else {
      // Only signal a reattached process after checking its private endpoint again.
      const verified = await this.connect(pid);

      try {
        signalling?.();
        process.kill(verified.pid, "SIGTERM");

        await within(
          verified.disconnected,
          "Codex did not close after shutdown.",
        );

        await waitForExit(verified.pid);
      } finally {
        await verified.close();
      }
    }

    await client?.close();
    // A leftover alias means Codex did not exit cleanly, so rmdir refuses.
    await rmdir(directory);
  }
}

interface RetireOptions {
  client?: AppServerClient;
  /** SIGTERM may have reached the server. Codex forces a stop on a second one. */
  signalled?: boolean;
  /** Runs just before the signal, so a caller can record it. */
  signalling?: () => void;
}

/** Whether the task server's PID still names a running process of this user. */
export function serverRunning(pid: number) {
  try {
    process.kill(pid, 0);

    return process.platform !== "linux" || isProcessRunning(pid);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // The task server ran as this user. A different user's process reused its PID.
    if (code === "ESRCH" || code === "EPERM") return false;
    throw error;
  }
}

/** The socket can disappear before a reattached process finishes exiting. */
async function waitForExit(pid: number) {
  const until = Date.now() + 10000;

  while (serverRunning(pid)) {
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
    await server.retire(pid, { client });
  }
}
