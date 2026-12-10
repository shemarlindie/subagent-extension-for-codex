import { expect, test } from "vitest";

import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import { Bridge } from "./bridge.ts";
import type { BridgeProcess } from "./host.ts";

type Read = Awaited<ReturnType<BridgeProcess["read"]>>;

/** A bridge over processes whose output the test writes. */
function bridgeOverFakes() {
  const processes: { sent: string[]; output: (read: Read) => void }[] = [];

  const bridge = new Bridge({
    directory: "/project",
    log: () => {},
    startBridge() {
      const reads: Read[] = [];
      const sent: string[] = [];
      let wake: ((read: Read) => void) | undefined;

      processes.push({
        sent,
        output(read) {
          if (wake) wake(read);
          else reads.push(read);
          wake = undefined;
        },
      });

      return Promise.resolve({
        send: async (text) => void sent.push(text),
        read: async () =>
          reads.shift() ??
          new Promise<Read>((resolve) => {
            wake = resolve;
          }),
        close: async () => {},
      });
    },
  });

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
