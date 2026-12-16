import { expect, test } from "vitest";

import { pluginInstalls } from "./plugin-installs.ts";

const entry = (name: string) => ({ pluginId: `${name}@shemarlindie` });

test("only both plugin IDs installed make a duplicate, whatever is available", () => {
  expect(
    pluginInstalls({
      installed: [entry("subagent-extension-for-codex")],
      available: [entry("subagent-platform")],
    }),
  ).toEqual({ duplicate: false });

  expect(
    pluginInstalls({
      installed: [
        entry("subagent-extension-for-codex"),
        entry("subagent-platform"),
      ],
    }),
  ).toEqual({ duplicate: true });
});
