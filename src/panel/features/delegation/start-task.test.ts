import assert from "node:assert/strict";

import { test } from "vitest";

import type { DelegateValues } from "./delegate-values.ts";
import { startTaskArguments } from "./start-task.ts";

test("a blocked mode submits as the fallback, and the sandbox as a boolean", () => {
  const input = startTaskArguments(
    {
      permission_mode: "bypassPermissions",
      approval_decider: "user",
      sandbox: "on",
      worker: "claude:implementer",
      model: "",
      runtimeMode: "none",
      costMode: "none",
    } as unknown as DelegateValues,
    [
      {
        provider: "claude",
        profiles: [],
        capabilities: {},
        policy: {
          managed: true,
          blocked: [
            {
              value: "bypassPermissions",
              reason: "Turned off by your organization",
            },
          ],
          notes: [],
        },
      },
    ],
    undefined,
  );

  assert.equal(input.provider_options?.claude?.permission_mode, "default");
  assert.equal(input.provider_options?.claude?.sandbox, true);
});
