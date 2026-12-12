import assert from "node:assert/strict";

import { test, vi } from "vitest";

import { claudeCodeHost, setSessionHint } from "./host.ts";

test("Claude Code hints follow the current session", () => {
  vi.stubEnv("CLAUDE_PROJECT_DIR", "/project a");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "first");

  assert.deepEqual(claudeCodeHost.hints(undefined), {
    directory: "file:///project%20a",
    conversation: "first",
  });

  setSessionHint("second");
  assert.equal(claudeCodeHost.hints(undefined).conversation, "second");

  assert.deepEqual(
    claudeCodeHost.hints({ "claudecode/sessionId": "current" }),
    {
      directory: "file:///project%20a",
      conversation: "current",
    },
  );
});
