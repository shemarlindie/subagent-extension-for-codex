import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import type { BridgeProcess, Host } from "./host.ts";

type Reply = {
  id: number;
  result?: unknown;
  error?: string;
  send_rejected?: boolean;
};

type Pending = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

/** The engine takes 4 MiB of UTF-8 a call, at most 3 bytes a code unit. */
const CHUNK = 1_000_000;

/**
 * How long the bridge stays up with no call open. A closed pane makes no
 * calls, so its Node process exits. Reopening the pane starts another.
 */
const IDLE_CLOSE_MS = 30_000;

/**
 * Calls service tools through the bridge process. It starts with the first
 * call, closes after a quiet spell, and a call after it exits starts another.
 */
export class Bridge {
  private child?: Promise<BridgeProcess>;
  private pending = new Map<number, Pending>();
  private writes: Promise<unknown> = Promise.resolve();
  private lastId = 0;
  private idleTimer?: ReturnType<typeof setTimeout>;

  constructor(private host: Pick<Host, "directory" | "log" | "startBridge">) {}

  async call(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    clearTimeout(this.idleTimer);
    const child = await this.connect();
    const id = ++this.lastId;

    const line = `${JSON.stringify({ id, name, args, directory: this.host.directory })}\n`;

    return new Promise((resolve, reject) => {
      const settle = () => this.forget(id);

      this.pending.set(id, { resolve, reject });

      signal?.addEventListener(
        "abort",
        () => {
          if (settle()) reject(new Error("The call was cancelled."));
        },
        { once: true },
      );

      this.write(child, line).catch((error: unknown) => {
        if (settle()) {
          reject(new Error("Could not reach the service.", { cause: error }));
        }
      });
    });
  }

  dispose() {
    this.close();
    this.fail("The panel has closed.");
  }

  /** Ends the process. The next call starts another. */
  private close() {
    clearTimeout(this.idleTimer);
    const { child } = this;
    this.child = undefined;
    void child?.then((process) => process.close()).catch(() => {});
  }

  /** Drops a call, and closes the process once none is open. */
  private forget(id: number) {
    const removed = this.pending.delete(id);

    if (removed && this.pending.size === 0 && this.child) {
      clearTimeout(this.idleTimer);

      this.idleTimer = setTimeout(() => {
        // A call may have opened since the timer started.
        if (this.pending.size === 0) this.close();
      }, IDLE_CLOSE_MS);
    }

    return removed;
  }

  private connect() {
    if (this.child) return this.child;
    const starting = (this.child = this.host.startBridge());

    starting.then(
      (child) => void this.follow(child, starting),
      () => {
        if (this.child === starting) this.child = undefined;
      },
    );

    return starting;
  }

  /** Writes lines whole and in order, since a long one takes several calls. */
  private write(child: BridgeProcess, line: string) {
    const write = this.writes.then(async () => {
      for (let start = 0; start < line.length;) {
        const end = chunkEnd(line, start + CHUNK);
        await child.send(line.slice(start, end));
        start = end;
      }
    });

    this.writes = write.catch(() => {});

    return write;
  }

  /** Settles calls from the bridge's output until it exits. */
  private async follow(child: BridgeProcess, starting: Promise<unknown>) {
    let rest = "";

    try {
      for (
        let read = await child.read();
        !("exit" in read);
        read = await child.read()
      ) {
        if (read.stream === "stderr") {
          this.host.log(read.text.trimEnd());
          continue;
        }

        const lines = (rest + read.text).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) this.settle(JSON.parse(line) as Reply);
      }
    } catch (error) {
      this.host.log(`Bridge read failed: ${String(error)}`);
    }

    if (this.child !== starting) return;
    this.child = undefined;
    this.fail("The connection to the service closed.");
  }

  private settle({ id, result, error, send_rejected }: Reply) {
    const call = this.pending.get(id);
    if (!call) return;
    this.forget(id);

    if (error === undefined) {
      call.resolve(result);

      return;
    }

    const Failure = send_rejected ? SendRejectedError : Error;
    call.reject(new Failure(error));
  }

  private fail(message: string) {
    for (const { reject } of this.pending.values()) reject(new Error(message));
    this.pending.clear();
  }
}

/** Where a chunk ends without splitting a surrogate pair. */
function chunkEnd(line: string, end: number) {
  const code = line.charCodeAt(end - 1);

  return end < line.length && code >= 0xd800 && code < 0xdc00 ? end - 1 : end;
}
