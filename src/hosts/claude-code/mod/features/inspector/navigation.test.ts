import { expect, test } from "vitest";

import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import { LocalState } from "../../runtime/local-state.ts";
import { canOpenTask } from "./navigation.ts";

const local = new LocalState(
  () => {},
  () => {},
);

const snapshot = (pending: boolean, browsing = false) =>
  ({
    page: "tasks",
    tab: "chat",
    browsing,
    selected: "a",
    tasks: [{ id: "a", ...(pending ? { pending_input: {} } : {}) }],
  }) as unknown as Snapshot;

test("tasks don't open over a desk that waits for an answer", () => {
  expect(canOpenTask(snapshot(false), local)).toBe(true);
  expect(canOpenTask(snapshot(true), local)).toBe(false);
  expect(canOpenTask(snapshot(true, true), local)).toBe(true);
});
