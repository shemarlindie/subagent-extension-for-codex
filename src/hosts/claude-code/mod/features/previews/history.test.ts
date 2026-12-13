import { expect, test } from "vitest";

import { startedTask } from "./history.ts";

test("a history row uses only its own start result in the current conversation", () => {
  const result = { id: "one", conversation_id: "chat" };
  const reply = { result, tasks: [{ ...result, id: "newer" }] };
  expect(startedTask(JSON.stringify(reply), "chat")).toBe("one");
  expect(startedTask({ structuredContent: reply }, "chat")).toBe("one");
  expect(startedTask(reply, "elsewhere")).toBeUndefined();
  expect(startedTask({ tasks: [result] }, "chat")).toBeUndefined();
  expect(startedTask("Interrupted", "chat")).toBeUndefined();
});
