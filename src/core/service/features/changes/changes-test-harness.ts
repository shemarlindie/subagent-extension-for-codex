import type { TestContext } from "vitest";

import { Changes } from "./changes.ts";
import { createChangesFixture } from "./store-test-harness.ts";

export { edit } from "./store-test-harness.ts";

export const changesFixture = (context: TestContext) =>
  createChangesFixture(context, (store) => new Changes(store));
