import { expect, test, vi } from "vitest";

import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import { Bridge } from "./bridge.ts";
import type { BridgeProcess } from "./host.ts";

type Read = Awaited<ReturnType<BridgeProcess["read"]>>;

/** A bridge over processes whose output the test writes. */
function bridgeOverFakes() {
  const processes: {
    sent: string[];
    output: (read: Read) => void;
    closed: boolean;
  }[] = [];

  const host: ConstructorParameters<typeof Bridge>[0] = {
    directory: "/project",
    log: () => {},
    startBridge() {
      const reads: Read[] = [];
      const sent: string[] = [];
      let wake: ((read: Read) => void) | undefined;

      const fake = {
        sent,
        closed: false,
        output(read: Read) {
          if (wake) wake(read);
          else reads.push(read);
          wake = undefined;
        },
      };

      processes.push(fake);

      return Promise.resolve({
        send: async (text) => void sent.push(text),
        read: async () =>
          reads.shift() ??
          new Promise<Read>((resolve) => {
            wake = resolve;
          }),
        close: async () => {
          fake.closed = true;
          fake.output({ exit: 0 });
        },
      });
    },
  };

  const bridge = new Bridge(host);

  return { bridge, processes };
}

const stdout = (text: string): Read => ({ stream: "stdout", text });

test("replies settle their own calls when they arrive split or out of order", async () => {
  const { bridge, processes } = bridgeOverFakes();
  const first = bridge.call("list_projects", {});
  const second = bridge.call("app_send_message", { message: "Hi" });
  const rejected = expect(second).rejects.toBeInstanceOf(SendRejectedError);
  await expect.poll(() => processes[0]?.sent.length).toBe(2);

  processes[0]?.output(stdout('{"id":2,"error":"Busy","send_rej'));
  processes[0]?.output(stdout('ected":true}\n{"id":1,"result":"do'));
  processes[0]?.output(stdout('ne"}\n'));

  await rejected;
  await expect(first).resolves.toBe("done");
});

test("an exit fails the open calls and the next call starts another process", async () => {
  const { bridge, processes } = bridgeOverFakes();
  const lost = bridge.call("list_projects", {});
  const failed = expect(lost).rejects.toThrow("connection to the service");
  await expect.poll(() => processes[0]?.sent.length).toBe(1);
  processes[0]?.output({ exit: 1 });
  await failed;

  const next = bridge.call("list_projects", {});
  await expect.poll(() => processes[1]?.sent.length).toBe(1);
  processes[1]?.output(stdout('{"id":2,"result":"back"}\n'));
  await expect(next).resolves.toBe("back");
});

test("a quiet bridge closes and the next call starts another process", async () => {
  vi.useFakeTimers();

  try {
    const { bridge, processes } = bridgeOverFakes();
    const first = bridge.call("list_projects", {});
    await vi.waitFor(() => expect(processes[0]?.sent.length).toBe(1));
    processes[0]?.output(stdout('{"id":1,"result":"one"}\n'));
    await expect(first).resolves.toBe("one");

    // The bridge closes 30 seconds after its last call.
    await vi.advanceTimersByTimeAsync(29_999);
    expect(processes[0]?.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(processes[0]?.closed).toBe(true);

    const second = bridge.call("list_projects", {});
    await vi.waitFor(() => expect(processes[1]?.sent.length).toBe(1));
    processes[1]?.output(stdout('{"id":2,"result":"two"}\n'));
    await expect(second).resolves.toBe("two");
  } finally {
    vi.useRealTimers();
  }
});

test("an open call keeps the bridge up", async () => {
  vi.useFakeTimers();

  try {
    const { bridge, processes } = bridgeOverFakes();
    const held = bridge.call("app_wait_for_updates", {});
    await vi.waitFor(() => expect(processes[0]?.sent.length).toBe(1));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(processes[0]?.closed).toBe(false);

    processes[0]?.output(stdout('{"id":1,"result":"done"}\n'));
    await expect(held).resolves.toBe("done");
  } finally {
    vi.useRealTimers();
  }
});
