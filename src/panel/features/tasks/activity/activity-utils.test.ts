import assert from "node:assert/strict";

import { test } from "vitest";

import { decodedEvent } from "../../../../core/shared/events/decode.ts";
import type { Event } from "../../../app/state/types.ts";
import {
  activityMessages,
  responsePreview,
  turnStats,
} from "./activity-utils.ts";

const completed = (data: Record<string, unknown>): Event =>
  decodedEvent({
    id: 1,
    task_id: "task",
    type: "agent.completed",
    timestamp: "2026-01-01T00:00:00.000Z",
    data,
  });

test("previews keep whole Unicode characters at either end", () => {
  const middle = "😀".repeat(99);
  const text = "A" + middle + "Z";

  assert.equal(responsePreview(text), "A" + middle + "...");
  assert.equal(responsePreview(text, true), "..." + middle + "Z");
});

test("turn stats count cached input from the validated payload", () => {
  assert.deepEqual(
    turnStats(
      completed({
        usage: {
          input_tokens: 10,
          cache_creation_input_tokens: 1000,
          cache_read_input_tokens: 2000,
          output_tokens: 0,
        },
      }),
    ),
    ["3K in · 0 out tokens"],
  );
});

test("thinking-only groups accept an array of thinking blocks", () => {
  const event = decodedEvent({
    id: 2,
    task_id: "task",
    type: "agent.content",
    timestamp: "2026-01-01T00:00:00.000Z",
    data: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "First thought" },
        { type: "thinking", thinking: "Second thought" },
      ],
    },
  });

  assert.equal(activityMessages([event]).onlyThinking, true);
});
