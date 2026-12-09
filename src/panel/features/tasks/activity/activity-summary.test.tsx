// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, onTestFinished, test } from "vitest";

import { ActivitySummary } from "./activity-summary.tsx";

test("only a cut-off summary shows its full text in a tooltip", async () => {
  onTestFinished(cleanup);
  const command = "git log --oneline --graph --decorate --all";
  const user = userEvent.setup();

  const view = render(
    <ActivitySummary className="activity-group-summary" text={command} />,
  );

  const line = view.container.querySelector("p");
  assert.ok(line);
  Object.defineProperty(line, "clientWidth", { value: 100 });

  Object.defineProperty(line, "scrollWidth", {
    configurable: true,
    value: 100,
  });

  // Wait past the tooltip's 250 ms open delay.
  await user.hover(line);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.queryByRole("tooltip")).toBeNull();

  await user.unhover(line);
  Object.defineProperty(line, "scrollWidth", { value: 300 });
  await user.hover(line);

  await waitFor(() =>
    assert.equal(screen.queryByRole("tooltip")?.textContent, command),
  );
});
