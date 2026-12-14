import { expect, test } from "vitest";

import { LocalState } from "../../runtime/local-state.ts";
import { startFeedback } from "./start-feedback.ts";

test("changing checkout or reopening the form drops old trust prompts and late errors", () => {
  const local = new LocalState(
    () => {},
    () => {},
  );

  const form = (request: number, path = "/a/") =>
    startFeedback(local, "new-task", request, path, "codex");

  const first = form(1);

  const prompt = {
    folder_trust: { repository: "/a", effective: null, version: "1" },
  };

  first.set(prompt);
  expect(form(1).prompt).toEqual(prompt);
  expect(form(1, "/b").prompt).toBeUndefined();

  const returned = form(1);
  first.set("late reply");
  expect(form(1).error).toBeUndefined();
  returned.set(prompt);
  expect(form(2).prompt).toBeUndefined();
});
