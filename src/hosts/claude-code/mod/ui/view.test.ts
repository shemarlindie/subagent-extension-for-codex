import { expect, test } from "vitest";

import { completeForm, takeText } from "./view.ts";

test("a truncated request leaves room for its explanation", () => {
  const form = completeForm(() => {
    takeText("x".repeat(100_000));

    return takeText("Approve");
  });

  expect(form).toBeUndefined();
  expect(takeText("Stop the turn")).toBe("Stop the turn");
});
