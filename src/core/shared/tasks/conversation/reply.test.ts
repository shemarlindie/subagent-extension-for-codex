import { expect, it } from "vitest";

import { replyExcerpt } from "./reply.ts";

it("drops an emoji split by the excerpt limit", () => {
  expect(replyExcerpt("a😀b", 2)).toBe("a… (truncated)");
});
