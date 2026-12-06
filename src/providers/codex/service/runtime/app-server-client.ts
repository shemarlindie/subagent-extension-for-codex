import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

import { z } from "zod";

import { within } from "../../../../core/service/platform/timeout.ts";
import { listEntries } from "./list-entries.ts";

const frame = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

type Frame = z.infer<typeof frame>;

export class NativeRequestError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export class ConnectionLost extends Error {
  constructor() {
    super("Lost the connection to the task's Codex app-server.");
  }
}

/**
 * The connection to one task server over its stdio, one JSON message per
 * line. A lost reply never replays a request.
 */
export class AppServerClient {
  /** Native spelling and physical identity of this server's home. */
  reportedHome!: string;
  home!: string;
  private sequence = 0;
  private incoming = new Map<string | number, AbortController>();
  private pending = new Map<
    number,
    ReturnType<typeof Promise.withResolvers<unknown>>
  >();

  private ended = Promise.withResolvers<Error>();
  private open = true;
  readonly disconnected = this.ended.promise;
  /** Native work observed since the last idle check, including short-lived requests. */
  activityVersion = 0;

  get awaitingResponse() {
    return this.incoming.size > 0;
  }

  onNotification?: (method: string, params: Record<string, unknown>) => void;
  onRequest?: (
    method: string,
    params: Record<string, unknown>,
    id: string | number,
    signal: AbortSignal,
  ) => Promise<unknown>;

  private constructor(
    private input: Writable,
    output: Readable,
  ) {
    const lines = createInterface({ input: output, crlfDelay: Infinity });

    lines.on("line", (line) => {
      if (!this.open) return;

      try {
        this.receive(frame.parse(JSON.parse(line)));
      } catch (error) {
        // Retrying the same invalid message cannot recover the connection.
        this.close(
          error instanceof Error ? error : new Error("Invalid Codex message."),
        );
      }
    });

    // The server exited or closed its output.
    lines.on("close", () => this.close());
    // A write after the server exited fails with EPIPE.
    input.on("error", () => this.close());
  }

  /** Initialize the server before sending task requests. */
  static async connect(input: Writable, output: Readable) {
    const client = new AppServerClient(input, output);

    try {
      const initialized = await client.request("initialize", {
        clientInfo: { name: "subagent-extension-for-codex", version: "1" },
        capabilities: { experimentalApi: true, requiredHumanApproval: true },
      });

      client.reportedHome = z
        .object({ codexHome: z.string().refine(isAbsolute) })
        .parse(initialized).codexHome;

      client.home = await realpath(client.reportedHome);
      client.send({ method: "initialized" });

      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  loadedThreads() {
    return listEntries(this, "thread/loaded/list", z.string());
  }

  /** A confirmed terminal turn wins if the peer disconnects afterwards. */
  untilDisconnect<T>(result: Promise<T>) {
    return Promise.race([
      result,
      this.disconnected.then((error) => {
        throw error;
      }),
    ]);
  }

  /** A symlink can move between readiness and the server that populates a cache entry. */
  verifyDiscoveryHome(expected: string) {
    if (this.home !== expected) {
      throw new Error("The Codex home changed during discovery. Retry.");
    }
  }

  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (!this.open) return Promise.reject(new ConnectionLost());
    const id = ++this.sequence;
    const request = Promise.withResolvers<unknown>();
    this.pending.set(id, request);
    this.send({ method, id, params });

    const historyRead = [
      "thread/items/list",
      "thread/turns/list",
      "thread/resume",
    ].includes(method);

    const treeMutation = [
      "thread/archive",
      "thread/unarchive",
      "thread/delete",
    ].includes(method);

    return within(
      request.promise,
      "Codex did not answer " + method + ".",
      historyRead || treeMutation ? 60_000 : 10_000,
    ).catch((error) => {
      if (!this.pending.delete(id) || historyRead) throw error;
      // A timed-out mutation may already be running, so stop using this server.
      this.close();
      throw new ConnectionLost();
    });
  }

  private receive(message: Frame) {
    const { id, method, params = {} } = message;

    if (
      method &&
      (id !== undefined ||
        method === "turn/started" ||
        method === "item/started")
    ) {
      this.activityVersion++;
    }

    if (method && id !== undefined) {
      void this.answer(id, method, params);
    } else if (method) {
      if (
        method === "serverRequest/resolved" &&
        (typeof params.requestId === "number" ||
          typeof params.requestId === "string")
      ) {
        this.incoming.get(params.requestId)?.abort();
      }

      this.onNotification?.(method, params);
    } else if (typeof id === "number") {
      const request = this.pending.get(id);
      this.pending.delete(id);

      if (message.error) {
        request?.reject(
          new NativeRequestError(message.error.code, message.error.message),
        );
      } else {
        request?.resolve(message.result);
      }
    }
  }

  private async answer(
    id: string | number,
    method: string,
    params: Record<string, unknown>,
  ) {
    let response;
    const controller = new AbortController();
    this.incoming.set(id, controller);

    try {
      if (!this.onRequest) throw new Error("Unsupported request");

      response = {
        id,
        result: await this.onRequest(method, params, id, controller.signal),
      };
    } catch {
      response = {
        id,
        error: { code: -32601, message: "Request unavailable for this task." },
      };
    }

    this.incoming.delete(id);

    if (!controller.signal.aborted && this.open) this.send(response);
  }

  private send(message: Record<string, unknown>) {
    this.input.write(JSON.stringify(message) + "\n");
  }

  /**
   * Stops reading and writing, and fails what is in flight with `reason`.
   * The server keeps running until its owner stops it.
   */
  close(reason: Error = new ConnectionLost()) {
    if (!this.open) return;
    this.open = false;

    for (const request of this.pending.values()) request.reject(reason);
    for (const controller of this.incoming.values()) controller.abort();
    this.incoming.clear();
    this.pending.clear();
    this.ended.resolve(reason);
  }
}
