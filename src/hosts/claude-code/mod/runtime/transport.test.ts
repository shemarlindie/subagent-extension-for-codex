import { expect, test } from "vitest";

import { ModTransport } from "./transport.ts";

test("a closed pane holds its update wait until it opens again", async () => {
  const sent: string[] = [];

  const transport = new ModTransport({
    directory: "/project",
    log: () => {},
    sessionId: () => Promise.resolve("session"),
    submit: () => Promise.resolve(),
    startBridge: () =>
      Promise.resolve({
        send: async (text) => void sent.push(text),
        read: () => new Promise(() => {}),
        close: async () => {},
      }),
  });

  transport.setShown(false);
  void transport.tool("app_wait_for_updates", {});
  void transport.tool("list_projects", {});

  // The later call goes out alone, so the wait is still held.
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain("list_projects");

  transport.setShown(true);
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toContain("app_wait_for_updates");
});
