import { realpath, stat } from "node:fs/promises";
import { connect } from "node:net";

import { Agent, WebSocket } from "undici";
import { z } from "zod";

import { within } from "./protocol-timeout.ts";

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
  private sequence = 0;
  private pending = new Map<
    number,
    ReturnType<typeof Promise.withResolvers<unknown>>
  >();

  private ended = Promise.withResolvers<Error>();
  private disconnectReason: Error = new ConnectionLost();
  readonly disconnected = this.ended.promise;
  onNotification?: (method: string, params: Record<string, unknown>) => void;
  onRequest?: (
    method: string,
    params: Record<string, unknown>,
  ) => Promise<unknown>;

  private constructor(
    private socket: WebSocket,
    private dispatcher: Agent,
  ) {
    socket.addEventListener("message", (event) => {
      try {
        this.receive(frame.parse(JSON.parse(String(event.data))));
      } catch (error) {
        this.disconnectReason =
          error instanceof Error ? error : new Error("Invalid Codex frame.");

        socket.close(1002, "Invalid protocol frame");
      }
    });

    socket.addEventListener("close", () => {
      for (const request of this.pending.values()) {
        request.reject(this.disconnectReason);
      }

      this.pending.clear();
      this.ended.resolve(this.disconnectReason);
      void dispatcher.destroy();
    });
  }

  static async connect(endpoint: string) {
    // Codex advertises an alias which can exceed the platform's sockaddr limit.
    const physical = await realpath(endpoint);
    const info = await stat(physical);

    if (
      !info.isSocket() ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0
    ) {
      throw new Error("Codex requires a user-only Unix socket.");
    }

    const dispatcher = new Agent({
      connect(_options, callback) {
        const socket = connect(physical);
        const failed = (error: Error) => callback(error, null);
        socket.once("error", failed);

        socket.once("connect", () => {
          socket.off("error", failed);
          callback(null, socket);
        });
      },
    });

    const socket = new WebSocket("ws://localhost/", { dispatcher });
    const client = new AppServerClient(socket, dispatcher);

    try {
      await within(
        new Promise<void>((resolve, reject) => {
          socket.addEventListener("open", () => resolve(), { once: true });

          socket.addEventListener("error", () => reject(new ConnectionLost()), {
            once: true,
          });
        }),
        "Timed out connecting to Codex.",
      );

      await client.request("initialize", {
        clientInfo: { name: "subagent-extension-for-codex", version: "1" },
        capabilities: { experimentalApi: true },
      });

      socket.send(JSON.stringify({ method: "initialized" }));

      return client;
    } catch (error) {
      await dispatcher.destroy();
      throw error;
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
      "thread/read",
      "thread/resume",
    ].includes(method);

    return within(
      request.promise,
      "Codex did not answer " + method + ".",
      historyRead ? 60_000 : 10_000,
    ).catch((error) => {
      if (!this.pending.delete(id) || historyRead) throw error;
      // A timed-out mutation may already be running. Reconnect and inspect history.
      this.socket.close();
      throw new ConnectionLost();
    });
  }

  private receive(message: Frame) {
    const { id, method, params = {} } = message;

    if (method && id !== undefined) {
      void this.answer(id, method, params);
    } else if (method) {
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

    try {
      if (!this.onRequest) throw new Error("Unsupported request");
      response = { id, result: await this.onRequest(method, params) };
    } catch {
      response = {
        id,
        error: { code: -32601, message: "Request unavailable for this task." },
      };
    }

    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(response));
    }
  }

  async close() {
    this.socket.close();

    try {
      await within(this.disconnected, "Codex did not close its connection.");
    } finally {
      await this.dispatcher.destroy();
    }
  }
}
