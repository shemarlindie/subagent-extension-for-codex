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
    rows: [
      { id: 2, timestamp: "01", kind: "tool", text: "Shell · cat storage.txt" },
    ],
  };

  const footer = document.createElement("div");
  document.body.append(footer);
  onTestFinished(() => footer.remove());

  const row = (item: ChatChild, activeTurn: boolean) => (
    <ChatChildRow agents={[item]} activeTurn={activeTurn} footer={footer} />
  );

  const view = render(row(child, true));
  const trigger = view.getByRole("button", { name: /Activity observed/ });
  expect(footer.contains(trigger)).toBe(true);
  await user.tab();
  expect(document.activeElement).toBe(trigger);
  await user.keyboard("{Enter}");

  const updated: ChatChild = {
    ...child,
    event_id: 4,
    rows: [
      ...child.rows,
      { id: 4, timestamp: "02", kind: "result", text: "Found **two files**." },
    ],
  };

  view.rerender(row(updated, false));
  const ended = view.getByRole("button", { name: /Outcome not reported/ });
  expect(footer.childElementCount).toBe(0);
  expect(document.activeElement).toBe(ended);
  expect(ended.getAttribute("aria-expanded")).toBe("true");
  expect(view.getByText("two files").tagName).toBe("STRONG");
  await user.keyboard(" ");
  await waitFor(() => expect(view.queryByRole("list")).toBeNull());
});

it("keeps an inspected child through grouping, later deliveries and turn completion", async () => {
  onTestFinished(cleanup);
  const user = userEvent.setup();
  const footer = document.createElement("div");
  document.body.append(footer);
  onTestFinished(() => footer.remove());

  const child = (id: string, time: string, text: string): ChatChild => ({
    kind: "child",
    id,
    name: id,
    event_id: Number(time),
    turn: 1,
    lifecycle: "started",
    rows: [{ kind: "message", id: Number(time), timestamp: time, text }],
  });

  const first = child("Amber", "02", "Reading [amber](https://example.com).");
  const blue = child("Blue", "03", "Reading blue");

  const renderTurn = (
    agents: [ChatChild, ...ChatChild[]],
    activeTurn = true,
  ) => <ChatChildRow agents={agents} activeTurn={activeTurn} footer={footer} />;

  const view = render(renderTurn([first]));
  await user.tab();
  await user.keyboard("{Enter}");
  await user.tab();

  expect(document.activeElement).toBe(
    view.getByRole("link", { name: "amber" }),
  );

  view.rerender(renderTurn([first, blue]));
  const amber = view.getByRole("button", { name: "Amber Running" });
  expect(footer.contains(amber)).toBe(true);
  expect(document.activeElement).toBe(amber);
  const group = view.getByRole("button", { name: /2 agents/ });
  expect(group.textContent).toContain("Amber · Reading");
  // An older action recovered after Blue must not win the latest preview.
  const recovered = { ...first, event_id: 4 };
  view.rerender(renderTurn([recovered, blue]));
  await user.keyboard(" ");
  expect(group.textContent).toContain("Blue · Reading blue");
  await user.keyboard("{Enter}");
  view.rerender(renderTurn([recovered, blue], false));

  const ended = view.getByRole("button", {
    name: "Amber Outcome not reported",
  });

  expect(footer.childElementCount).toBe(0);
  expect(document.activeElement).toBe(ended);
  expect(ended.getAttribute("aria-expanded")).toBe("true");
});
