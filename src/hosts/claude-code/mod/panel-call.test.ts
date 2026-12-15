import type { EngineInterface } from "claude-code";
import { expect, test, vi } from "vitest";

import { callPanelTool } from "./panel-call.ts";

test("concurrent pane calls share one key after a failed state read", async () => {
  const hostError = new Error("State unavailable");

  const state = {
    get: vi
      .fn(async () => ({ value: undefined, version: 0 }))
      .mockRejectedValueOnce(hostError),
    set: vi.fn(async () => ({ isSet: true, version: 1 })),
  };

  const mcp = {
    call: vi.fn<EngineInterface["mcp"]["call"]>().mockResolvedValue({
      isError: false,
      content: [{ type: "text", text: '{"result":null}' }],
    }),
  };

  const call = () => callPanelTool({ state, mcp }, "list_projects", {});

  await expect(call()).rejects.not.toThrow(hostError.message);
  expect(mcp.call).not.toHaveBeenCalled();

  await Promise.all([call(), call()]);
  expect(state.set).toHaveBeenCalledTimes(1);
  const key = mcp.call.mock.calls[0]?.[2]?.key;
  expect(state.set).toHaveBeenCalledWith(expect.anything(), key);
  expect(key).toHaveLength(36);

  expect(mcp.call).toHaveBeenCalledTimes(2);
  expect(mcp.call.mock.calls[1]?.[2]?.key).toBe(key);
});
