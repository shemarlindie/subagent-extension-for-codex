import { once } from "node:events";
import { realpath, stat } from "node:fs/promises";
import { connect } from "node:net";
import { isAbsolute } from "node:path";

import WebSocket from "ws";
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

/** One connection to an owned server. A lost reply never replays a request. */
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
  private disconnectReason: Error = new ConnectionLost();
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

  private constructor(private socket: WebSocket) {
    socket.on("error", (error: NodeJS.ErrnoException) => {
      // Retrying the same invalid frame cannot recover the connection.
      if (error.code?.startsWith("WS_ERR_")) this.disconnectReason = error;
      socket.terminate();
    });

    socket.addEventListener("message", (event) => {
      try {
        if (typeof event.data !== "string") {
          throw new Error("Expected a text frame from Codex.");
        }

        this.receive(frame.parse(JSON.parse(event.data)));
      } catch (error) {
        this.disconnectReason =
          error instanceof Error ? error : new Error("Invalid Codex frame.");

        socket.close(4002, "Invalid protocol frame");
      }
    });

    socket.addEventListener("close", () => {
      for (const request of this.pending.values()) {
        request.reject(this.disconnectReason);
      }

      for (const controller of this.incoming.values()) controller.abort();
      this.incoming.clear();
      this.pending.clear();
      this.ended.resolve(this.disconnectReason);
    });
  }

  /** Connect to the physical socket and verify its server before sending task requests. */
  static async connect(physical: string, expectedPid?: number) {
    const info = await stat(physical);

    if (
      !info.isSocket() ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0
    ) {
      throw new Error("Codex requires a user-only Unix socket.");
    }

    const socket = new WebSocket("ws://localhost/", {
      createConnection: () => connect(physical),
      maxPayload: 128 * 1024 * 1024,
      perMessageDeflate: false,
    });

    const client = new AppServerClient(socket);

    try {
      await within(once(socket, "open"), "Timed out connecting to Codex.");

      const initialized = await client.request("initialize", {
        clientInfo: { name: "subagent-extension-for-codex", version: "1" },
        capabilities: { experimentalApi: true, requiredHumanApproval: true },
      });

      client.reportedHome = z
        .object({ codexHome: z.string().refine(isAbsolute) })
        .parse(initialized).codexHome;

      client.home = await realpath(client.reportedHome);

      socket.send(JSON.stringify({ method: "initialized" }));

      const pid = await client.processId();

      if (expectedPid !== undefined && pid !== expectedPid) {
        throw new Error("Codex execution owner changed.");
      }

      return Object.assign(client, { pid });
    } catch (error) {
      socket.terminate();
      throw error;
    }
  }

  loadedThreads() {
    return listEntries(this, "thread/loaded/list", z.string());
  }

  async processId() {
    const { process } = z
      .object({ process: z.object({ id: z.number().int().positive() }) })
      .parse(await this.request("server/diagnostics", {}));

    return process.id;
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
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new ConnectionLost());
    }

    const id = ++this.sequence;
    const request = Promise.withResolvers<unknown>();
    this.pending.set(id, request);
    this.socket.send(JSON.stringify({ method, id, params }));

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
      // A timed-out mutation may already be running. Reconnect and inspect history.
      this.socket.close();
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

    if (
      !controller.signal.aborted &&
      this.socket.readyState === WebSocket.OPEN
    ) {
      this.socket.send(JSON.stringify(response));
    }
  }

  async close() {
    this.socket.close();

    try {
      await within(this.disconnected, "Codex did not close its connection.");
    } finally {
      this.socket.terminate();
    }
  }
}
