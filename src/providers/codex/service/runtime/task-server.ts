import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, realpath, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { AppServerClient } from "./app-server-client.ts";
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
    approvalPolicy: z.string(),
    approvalsReviewer: z.string(),
    home: z.string(),
  }),
  observed: z.array(z.string()),
  outcome: z
    .object({
      status: z.string(),
      completedAt: z.number().optional(),
      error: z.string().optional(),
      reply: z.string(),
    })
    .optional(),
  promptId: z.string(),
  threadId: z.string().optional(),
  turnId: z.string().optional(),
  dispatched: z.boolean(),
});

export type ExecutionState = z.infer<typeof executionState>;

/** The service-owned endpoint is derived from a nonce, never from worker input. */
export class TaskServer {
  private child?: ChildProcess;
  private exited?: Promise<void>;
  readonly endpoint: string;
  constructor(root: string, key: string) {
    this.endpoint = join(root, z.uuid().parse(key), "worker.sock");
  }

  async start(settings: LaunchSettings, workspace: string) {
    const directory = dirname(this.endpoint);
    await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
    await mkdir(directory, { mode: 0o700 });

    const child = spawn(
      settings.executable,
      ["app-server", "--listen", "unix://" + this.endpoint, ...settings.args],
      {
        cwd: workspace,
        env: { ...settings.env, CODEX_HOME: settings.home },
        detached: true,
        stdio: "ignore",
      },
    );

    this.child = child;

    this.exited = new Promise<void>((resolve) =>
      child.once("close", () => resolve()),
    );

    try {
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("spawn", resolve);
      });
    } catch (error) {
      await rmdir(directory);
      throw error;
    }

    if (!child.pid) throw new Error("Codex did not start.");

    return child.pid;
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
      this.child.kill("SIGTERM");

      if (this.exited) {
        await within(this.exited, "Codex did not exit after shutdown.");
      }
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
      } finally {
        await verified.close();
      }
    }

    await client?.close();
    // The native server removes its alias during shutdown.
    await rmdir(dirname(this.endpoint));
  }
}
