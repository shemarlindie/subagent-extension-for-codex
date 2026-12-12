import type { Engine } from "claude-code";
import { expect, test, vi } from "vitest";

import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import { callPanelTool } from "../panel-call.ts";
import type { Host } from "./host.ts";
import { ModTransport } from "./transport.ts";

function setup() {
  const sessionId = vi.fn().mockResolvedValue("session");
  const call = vi.fn<Host["callPanelTool"]>().mockResolvedValue({});

  const transport = new ModTransport({
    sessionId,
    callPanelTool: call,
    submit: vi.fn(),
  });

  return { transport, call, sessionId };
}

test("a closed pane holds startup and update waits until it opens", async () => {
  const { transport, call, sessionId } = setup();
  const initial = transport.initialConversation();
  const wait = transport.tool("app_wait_for_updates");
  await transport.tool("list_projects");
  expect(call).toHaveBeenCalledExactlyOnceWith("list_projects", {});

  expect(sessionId).not.toHaveBeenCalled();
  transport.setVisible(true);
  await expect(initial).resolves.toBe("session");
  await wait;
  expect(call).toHaveBeenCalledTimes(2);
  expect(call).toHaveBeenLastCalledWith("app_wait_for_updates", {});
});

test("replies give the result, or throw the error the panel expects", async () => {
  const state = {
    get: () => Promise.resolve({}),
    set: () => Promise.resolve(),
  };

  const answers: Record<string, unknown> = {
    app_send_message: { error: "Busy", send_rejected: true },
    get_task: { error: "Not found" },
    list_projects: { result: "done" },
  };

  const mcp: Engine["mcp"] = {
    async call(_server, _tool, input) {
      const body = answers[String(input?.name)];
      const text = body ? JSON.stringify(body) : "Connection closed";

      return { isError: !body, content: [{ type: "text", text }] };
    },
  };

  const { transport, call } = setup();

  call.mockImplementation((name, args) =>
    callPanelTool({ mcp, state }, name, args),
  );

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
  const { transport, call } = setup();
  transport.setVisible(true);
  call.mockReturnValue(new Promise(() => {}));
  const abort = new AbortController();
  const pending = transport.tool("app_wait_for_updates", {}, abort.signal);
  expect(call).toHaveBeenCalledOnce();

  abort.abort();
  await expect(pending).rejects.toThrow("cancelled");
});

test("a cancelled wait never leaves the pane, even when it reopens", async () => {
  const { transport, call } = setup();
  transport.setVisible(true);
  transport.setVisible(false);
  const abort = new AbortController();
  const wait = transport.tool("app_wait_for_updates", {}, abort.signal);
  abort.abort();
  await expect(wait).rejects.toThrow("cancelled");

  transport.setVisible(true);

  await expect(transport.tool("list_tasks", {}, abort.signal)).rejects.toThrow(
    "cancelled",
  );

  expect(call).not.toHaveBeenCalled();
});

test("only the latest task or session request can change scope or report an error", async () => {
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();

  const { transport, call, sessionId } = setup();
  const latest = { panel_scope: { conversation_id: "new" } };

  call
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockResolvedValue(latest);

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

  expect(call).not.toHaveBeenCalled();
  expect(status).not.toHaveBeenCalled();

  // Supersede "This conversation" while it is still reading the host session.
  const current = transport.showContext();
  const task = transport.showContext({ task_id: "old" });
  const session = transport.showContext({ conversation_id: "older" });
  await transport.showContext(latest.panel_scope);
  await expect(current).resolves.toBe(false);
  expect(sessionId).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledTimes(3);

  expect(call).toHaveBeenLastCalledWith("get_panel_context", {
    conversation_id: "new",
  });

  first.resolve({ panel_selection: { task_id: "old" } });
  second.reject(new Error("Obsolete"));
  await expect(task).resolves.toBe(false);
  await expect(session).resolves.toBe(false);

  expect(scope).toHaveBeenCalledExactlyOnceWith(latest);
});
