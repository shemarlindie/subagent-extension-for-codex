import type { Engine } from "claude-code";
import { expect, test, vi } from "vitest";

import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import { callPanelTool } from "../panel-call.ts";
import { ModTransport } from "./transport.ts";

/** A transport whose service calls answer with `answer`. */
function transportOver(
  answer: (name: string) => Promise<{ isError: boolean; text: string }>,
) {
  const called: string[] = [];

  const state: Engine["state"] = {
    get: () => Promise.resolve({}),
    set: () => Promise.resolve(),
  };

  const mcp: Engine["mcp"] = {
    async call(_server, _tool, input) {
      const name = String(input?.name);
      called.push(name);
      const { isError, text } = await answer(name);

      return { isError, content: [{ type: "text", text }] };
    },
  };

  const transport = new ModTransport({
    sessionId: () => Promise.resolve("session"),
    submit: () => Promise.resolve(),
    callPanelTool: (name, args) => callPanelTool({ mcp, state }, name, args),
  });

  return { transport, called };
}

const json = (body: unknown) =>
  Promise.resolve({ isError: false, text: JSON.stringify(body) });

test("a closed pane holds its update wait until it opens again", async () => {
  const { transport, called } = transportOver(() => json({ result: {} }));

  transport.setVisible(false);
  void transport.tool("app_wait_for_updates", {});
  await transport.tool("list_projects", {});

  // The later call goes out alone, so the wait is still held.
  expect(called).toEqual(["list_projects"]);

  transport.setVisible(true);

  await expect
    .poll(() => called)
    .toEqual(["list_projects", "app_wait_for_updates"]);
});

test("replies give the result, or throw the error the panel expects", async () => {
  const { transport } = transportOver(async (name) => {
    if (name === "app_send_message") {
      return json({ error: "Busy", send_rejected: true });
    }

    if (name === "get_task") return json({ error: "Not found" });

    // The tool's refusal and a dead server answer in plain text.
    return name === "list_projects"
      ? json({ result: "done" })
      : { isError: true, text: "Connection closed" };
  });

  await expect(transport.tool("list_projects")).resolves.toBe("done");

  await expect(transport.tool("send_message")).rejects.toBeInstanceOf(
    SendRejectedError,
  );

  const notFound = transport.tool("get_task");
  await expect(notFound).rejects.toThrow("Not found");
  await expect(notFound).rejects.not.toBeInstanceOf(SendRejectedError);

  await expect(transport.tool("list_tasks")).rejects.toThrow(
    "Connection closed",
  );
});

test("an aborted call rejects without waiting for its reply", async () => {
  const { transport } = transportOver(() => new Promise(() => {}));
  const abort = new AbortController();
  const call = transport.tool("app_wait_for_updates", {}, abort.signal);

  abort.abort();
  await expect(call).rejects.toThrow("cancelled");
});

test("a cancelled wait never leaves the pane, even when it reopens", async () => {
  const { transport, called } = transportOver(() => json({ result: {} }));
  transport.setVisible(false);
  const abort = new AbortController();
  const wait = transport.tool("app_wait_for_updates", {}, abort.signal);
  abort.abort();
  await expect(wait).rejects.toThrow("cancelled");

  transport.setVisible(true);

  await expect(transport.tool("list_tasks", {}, abort.signal)).rejects.toThrow(
    "cancelled",
  );

  expect(called).toEqual([]);
});

test("only the latest task or session request can change scope or report an error", async () => {
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();

  const callPanelTool = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockResolvedValue({ panel_scope: { conversation_id: "new" } });

  const sessionId = vi.fn().mockResolvedValue("original");

  const transport = new ModTransport({
    sessionId,
    callPanelTool,
    submit: vi.fn(),
  });

  const scope = vi.fn();
  const status = vi.fn();

  await transport.connect({
    scope,
    status,
    host: vi.fn(),
    teardown: vi.fn(),
    login: vi.fn(),
    draft: vi.fn(),
    revision: vi.fn(),
  });

  expect(callPanelTool).not.toHaveBeenCalled();
  expect(status).not.toHaveBeenCalled();
  await expect(transport.initialConversation()).resolves.toBe("original");

  const task = transport.showTask("old");
  const session = transport.showSession("older");
  await transport.showSession("new");
  expect(sessionId).toHaveBeenCalledTimes(1);

  expect(callPanelTool).toHaveBeenLastCalledWith("get_panel_context", {
    conversation_id: "new",
  });

  first.resolve({ panel_selection: { task_id: "old" } });
  second.reject(new Error("Obsolete"));
  await expect(task).resolves.toBe(false);
  await expect(session).resolves.toBe(false);

  expect(scope).toHaveBeenCalledExactlyOnceWith({
    panel_scope: { conversation_id: "new" },
  });
});
