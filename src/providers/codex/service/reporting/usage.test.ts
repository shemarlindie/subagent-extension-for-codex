import { expect, it } from "vitest";

import { baseline, turnUsage } from "./usage.ts";

it("attributes only the change since the previous completed usage snapshot for this session", () => {
  const total = {
    inputTokens: 500,
    cachedInputTokens: 300,
    cacheWriteInputTokens: 0,
    outputTokens: 25,
    reasoningOutputTokens: 5,
    totalTokens: 525,
  };

  const task = {
    session_id: "root",
    turn: 2,
    provider: "codex",
    provider_options: {
      codex: { token_usage: { thread_id: "root", through_turn: 1, total } },
    },
  };

  const usage = {
    ...total,
    inputTokens: 550,
    cachedInputTokens: 330,
    outputTokens: 40,
    totalTokens: 590,
  };

  expect(turnUsage({ baseline: baseline(task), usage })).toEqual({
    input_tokens: 20,
    cache_read_input_tokens: 30,
    cache_creation_input_tokens: 0,
    output_tokens: 15,
  });

  expect(baseline({ ...task, session_id: "other" })).toBeUndefined();

  const missingEnd = {
    ...task,
    provider_options: { codex: { token_usage: { thread_id: "root", total } } },
  };

  expect(turnUsage({ baseline: baseline(missingEnd), usage })).toBeUndefined();
});
