import { spawn, type ChildProcessByStdio } from "node:child_process";
import { once } from "node:events";
import { stat } from "node:fs/promises";
import type { Readable, Writable } from "node:stream";

import type { z } from "zod";

import { within } from "../../../../core/service/platform/timeout.ts";
import type { PermissionProfile } from "../../shared/settings.ts";
import type { tokenCounts } from "../../shared/usage.ts";
import { AppServerClient, ConnectionLost } from "./app-server-client.ts";
import type { PatchFile } from "./file-approvals.ts";

export class CodexStartupError extends Error {}

export interface LaunchSettings {
  executable: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

type TokenCounts = z.infer<typeof tokenCounts>;

/** What one Codex turn tracks while its server runs. */
export interface ExecutionState {
  policy: {
    model: string;
    effective?: {
      approvalPolicy: "never" | "on-request";
      approvalsReviewer: "user" | "auto_review";
      permissions: string;
      mode: PermissionProfile;
      model: string;
      effort?: string;
      subagents: boolean;
    };
  };
  patches?: Record<string, PatchFile[]>;
  usage?: TokenCounts;
  compaction?: { id: string; tokens: { before: number; after: number } };
  baseline?: TokenCounts;
  started?: string[];
  observed: string[];
  outcome?: {
    status: string;
    completedAt?: number;
    error?: string;
    reply: string;
  };
  retained?: {
    rootTurns: Record<string, number>;
    children: string[];
    retiring?: true;
  };
  missingHistory?: true;
  manualCompact?: true;
  promptId: string;
  threadId?: string;
  turnId?: string;
  dispatched: boolean;
  dispatchedAt?: number;
}

/**
 * One `codex app-server` child that speaks to the service over stdio. It exits
 * when its input closes, so it never outlives the service.
 */
export class TaskServer {
  private child?: ChildProcessByStdio<Writable, Readable, null>;
  /** Present until the server answers its first request. */
  private pendingLaunch?: string;

  async start(settings: LaunchSettings, workspace: string) {
    this.pendingLaunch = settings.env.CODEX_HOME
      ? `Check CODEX_HOME (${settings.env.CODEX_HOME}) and the CLI configuration. Launch folder: ${workspace}.`
      : `Check the CLI configuration. Launch folder: ${workspace}.`;

    // Codex reports failures through the protocol, so stderr is discarded.
    const child = spawn(settings.executable, ["app-server", ...settings.args], {
      cwd: workspace,
      env: settings.env,
      stdio: ["pipe", "pipe", "ignore"],
    });

    this.child = child;

    try {
      await once(child, "spawn");
    } catch (error) {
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
  }

  /** Initializes the server. A server that exits first failed to start. */
  async connect() {
    const { child } = this;
    if (!child) throw new Error("Codex did not start.");

    try {
      const client = await AppServerClient.connect(child.stdin, child.stdout);
      this.pendingLaunch = undefined;

      return client;
    } catch (error) {
      if (error instanceof ConnectionLost) {
        throw new CodexStartupError(
          "Codex exited before its app server started. " + this.pendingLaunch,
          { cause: error },
        );
      }

      throw error;
    }
  }

  /**
   * Stops the server with SIGTERM and waits for a clean exit, which ends its
   * commands. One that doesn't exit in time is killed. Throws unless the
   * server exited cleanly. A server that never started has no work to end.
   */
  async retire() {
    const { child } = this;
    if (!child) return;

    if (this.pendingLaunch !== undefined) {
      child.kill("SIGKILL");

      return;
    }

    if (!child.kill("SIGTERM")) {
      throw new Error("Codex exited before graceful shutdown.");
    }

    try {
      const [code, signal] = await within(
        once(child, "exit"),
        "Codex did not exit after shutdown.",
      );

      if (code !== 0 && signal !== "SIGTERM") {
        throw new Error("Codex exited unexpectedly during shutdown.");
      }
    } catch (error) {
      child.kill("SIGKILL");
      throw error;
    }
  }
}

/** Runs a read on a short-lived server started in `cwd`. */
export async function withTaskServer<T>(
  cwd: string,
  launch: LaunchSettings,
  read: (client: AppServerClient) => Promise<T>,
) {
  const server = new TaskServer();
  await server.start(launch, cwd);

  try {
    return await read(await server.connect());
  } finally {
    await server.retire();
  }
}
