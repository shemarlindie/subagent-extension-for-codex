import assert from "node:assert/strict";

import { test } from "vitest";

import type { DelegateValues } from "./delegate-values.ts";
import { startTaskArguments } from "./start-task.ts";

test("task forms submit each worker's permission fallback and preserve blocks without one", () => {
  const forms = [
    {
      provider: "claude",
      mode: "bypassPermissions",
      fallback: "default",
      expected: {
        permission_mode: "default",
        approval_decider: "user",
        sandbox: true,
      },
    },
    {
      provider: "codex",
      mode: "ask",
      fallback: "read-only",
      expected: { permission_profile: "read-only", approval_decider: "user" },
    },
    {
      provider: "codex",
      mode: "full-access",
      expected: { permission_profile: "full-access", approval_decider: "user" },
    },
  ];

  for (const { provider, mode, fallback, expected } of forms) {
    const input = startTaskArguments(
      {
        profile: "implementer",
        permission_mode: mode,
        approval_decider: "user",
        sandbox: "on",
        model: "",
        runtimeMode: "none",
        costMode: "none",
      } as DelegateValues,
      provider,
      [
        {
          provider,
          profiles: [],
          capabilities: {},
          policy: {
            managed: true,
            blocked: [
              { value: mode, fallback, reason: "Disabled by managed policy" },
            ],
            notes: [],
          },
        },
      ],
      undefined,
    );

    assert.deepEqual(input.provider_options?.[provider], expected);
  }
});
