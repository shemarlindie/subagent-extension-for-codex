import assert from "node:assert/strict";

import { test, vi } from "vitest";

import { claudeCodeHost } from "./host.ts";

test("Claude Code hints prefer the call's session to the one the server started with", () => {
  vi.stubEnv("CLAUDE_PROJECT_DIR", "/project a");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "first");

  assert.deepEqual(claudeCodeHost.hints(undefined), {
    directory: "file:///project%20a",
    conversation: "first",
  });

  assert.deepEqual(
    claudeCodeHost.hints({ "claudecode/sessionId": "current" }),
    {
      directory: "file:///project%20a",
      conversation: "current",
    },
  );
});
