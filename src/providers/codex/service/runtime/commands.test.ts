import { expect, it } from "vitest";

import { commandRefusal } from "./commands.ts";

it("rejects compact arguments, reserved names and unlisted skills", () => {
  expect(commandRefusal("compact", true, "/compact focus")).toBeTruthy();
  expect(commandRefusal("model", false)).toBeTruthy();
  expect(commandRefusal("notebook", undefined)).toBeTruthy();
  expect(commandRefusal("notebook", false)).toBeUndefined();
});
