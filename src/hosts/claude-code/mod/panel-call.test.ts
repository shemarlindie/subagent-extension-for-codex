import type { Engine } from "claude-code";
import { expect, test, vi } from "vitest";

import { callPanelTool } from "./panel-call.ts";

test("concurrent pane calls share one key after a failed state read", async () => {
  const state = {
    get: vi
      .fn<Engine["state"]["get"]>()
      .mockRejectedValueOnce(new Error("State unavailable"))
      .mockResolvedValue({}),
    set: vi.fn<Engine["state"]["set"]>().mockResolvedValue(undefined),
  };

  const mcp = {
    call: vi.fn<Engine["mcp"]["call"]>().mockResolvedValue({
      isError: false,
      content: [{ type: "text", text: '{"result":null}' }],
    }),
  };

  const call = () => callPanelTool({ state, mcp }, "list_projects", {});

  await expect(call()).rejects.toThrow("reconnect subx");
  expect(mcp.call).not.toHaveBeenCalled();

  await Promise.all([call(), call()]);
  expect(state.set).toHaveBeenCalledTimes(1);
  const key = state.set.mock.calls[0]?.[1];
  expect(key).toHaveLength(36);

  expect(mcp.call.mock.calls.map(([, , input]) => input?.key)).toEqual([
    key,
    key,
  ]);
});
