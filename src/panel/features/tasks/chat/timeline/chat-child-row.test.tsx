// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, onTestFinished } from "vitest";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { ChatChildRow } from "./chat-child-row.tsx";

it("keeps an open child focused through a live update and a missing terminal marker", async () => {
  onTestFinished(cleanup);
  const user = userEvent.setup();

  const child: ChatChild = {
    id: "child_1_a",
    turn: 1,
    event_id: 2,
    kind: "child",
    name: "Check storage",
    rows: [{ id: 2, kind: "tool", text: "Shell · cat storage.txt" }],
  };

  const row = (item: ChatChild, activeTurn: boolean) => (
    <ChatChildRow item={item} activeTurn={activeTurn} arriving={false} />
  );

  const view = render(row(child, true));
  const trigger = view.getByRole("button", { name: /Activity observed/ });
  await user.tab();
  expect(document.activeElement).toBe(trigger);
  await user.keyboard("{Enter}");

  const updated: ChatChild = {
    ...child,
    event_id: 4,
    rows: [
      ...child.rows,
      { id: 4, kind: "result", text: "Found **two files**." },
    ],
  };

  view.rerender(row(updated, false));
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.textContent).toContain("Outcome not reported");
  expect(view.getByText("two files").tagName).toBe("STRONG");
  await user.keyboard(" ");
  await waitFor(() => expect(view.queryByRole("list")).toBeNull());
});
