import { expect, test } from "vitest";

import { workerIntegrations } from "./integrations.ts";

test("workers with integrations load neither the current nor the renamed parent plugin", () => {
  const config = {
    plugins: {
      "subagent-extension-for-codex@shemarlindie": {},
      "subagent-platform@shemarlindie": {},
      "other@shemarlindie": {},
    },
    mcp_servers: {
      "subagent-extension-for-codex": {},
      "subagent-platform": { url: "http://127.0.0.1:17317/mcp" },
      other: {},
    },
  };

  expect(workerIntegrations(config, true)).toEqual({
    plugins: {
      "subagent-extension-for-codex@shemarlindie": { enabled: false },
      "subagent-platform@shemarlindie": { enabled: false },
    },
    mcp_servers: {
      "subagent-extension-for-codex": {
        command: "/usr/bin/false",
        enabled: false,
      },
      "subagent-platform": { url: "http://127.0.0.1", enabled: false },
    },
  });
});
