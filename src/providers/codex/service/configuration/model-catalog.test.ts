import { expect, it } from "vitest";

import { modelLabel } from "./model-catalog.ts";

it("shortens versioned GPT labels with a name and keeps other GPT labels verbatim", () => {
  expect(
    ["GPT-6.1 Terra", "gpt-6-Luna", "GPT-6.2", "GPT-Custom"].map(modelLabel),
  ).toEqual(["6.1 Terra", "6 Luna", "GPT-6.2", "GPT-Custom"]);
});
