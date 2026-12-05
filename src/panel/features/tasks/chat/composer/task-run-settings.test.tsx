// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";

import type { ChatItem } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { ControllerContext } from "../../../../app/state/controller-context.tsx";
import { setup, task } from "../../../../app/state/controller-test-harness.ts";
import type { Task } from "../../../../app/state/types.ts";
import { TaskRunSettings } from "./task-run-settings.tsx";

function settingsOf(overrides: Partial<Task>, items: ChatItem[] = []) {
  const { controller } = setup();

  vi.spyOn(controller, "getSnapshot").mockReturnValue({
    ...controller.getSnapshot(),
    chat: { task: "task-1", cursor: 2, items },
    projectWorkers: {
      "": [
        {
          provider: "claude",
          profiles: [],
          capabilities: {},
          models: [
            {
              value: "opus",
              resolvedModel: "claude-opus-5-5",
              displayName: "Opus 5.5",
              description: "",
            },
          ],
        },
      ],
    },
  });

  onTestFinished(cleanup);
  onTestFinished(() => controller.dispose());

  const view = render(
    <ControllerContext.Provider value={controller}>
      <TaskRunSettings task={{ ...task("task-1"), ...overrides }} />
    </ControllerContext.Provider>,
  );

  return {
    list: view.getByRole("list", { name: "Task settings" }),
    // The summary item names what the task started with, and its tooltip shows it.
    summary: view.getByRole("listitem", { name: /^Worker profile/ }),
  };
}

test("a Default task names what it ran, without a requested line", () => {
  const { list, summary } = settingsOf({
    model: "default",
    reasoning_effort: "default",
    provider_options: {
      claude: { effective: { model: "claude-opus-5-5", effort: "medium" } },
    },
  });

  expect(list.textContent).toContain("Opus 5.5");
  expect(list.textContent).toContain("Medium");

  expect(summary.getAttribute("aria-label")).not.toContain(
    "The task couldn’t use",
  );
});

test("each override uses the reason for its current setting and values", () => {
  const note = {
    kind: "note",
    note: "limited",
    id: "evt_1",
    event_id: 1,
    timestamp: "",
  } as const;

  const { summary } = settingsOf(
    {
      model: "sonnet",
      reasoning_effort: "xhigh",
      provider_options: {
        claude: { effective: { model: "claude-opus-5-5", effort: "high" } },
      },
    },
    [
      {
        ...note,
        limit: { setting: "model", requested: "sonnet", effective: "haiku" },
        text: "Stale model reason.",
      },
      {
        ...note,
        id: "evt_2",
        event_id: 2,
        limit: {
          setting: "reasoning_effort",
          requested: "xhigh",
          effective: "high",
        },
        text: "Running with High reasoning. Managed policy caps reasoning.",
      },
    ],
  );

  expect(summary.getAttribute("aria-label")).toContain(
    "The task couldn’t use these requested settings. Model: sonnet. Reasoning: Xhigh. Managed policy caps reasoning.",
  );

  expect(summary.getAttribute("aria-label")).not.toContain(
    "Stale model reason.",
  );
});

test("Codex shows its native permission and omits matching requested settings", () => {
  const { list, summary } = settingsOf({
    provider: "codex",
    worker_profile: "implementer",
    model: "gpt-6-luna",
    reasoning_effort: "high",
    provider_options: {
      codex: {
        permission_profile: "auto",
        effective: {
          permission_profile: "auto",
          model: "gpt-6-luna",
          effort: "high",
        },
      },
    },
  });

  expect(list.textContent).toContain("Approve for me");

  expect(summary.getAttribute("aria-label")).toContain(
    "Permissions: Approve for me",
  );

  expect(summary.getAttribute("aria-label")).not.toContain(
    "The task couldn’t use",
  );
});

test("a queued Codex reviewer shows the read-only access its role requires", () => {
  const { summary } = settingsOf({
    status: "queued",
    provider: "codex",
    worker_profile: "reviewer",
    provider_options: { codex: { permission_profile: "full-access" } },
  });

  expect(summary.getAttribute("aria-label")).toContain(
    "Permissions: Read only. The task couldn’t use this requested setting. Permissions: Full access. Reviewer tasks require Read only permissions.",
  );
});
