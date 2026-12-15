import { describe, expect, test } from "vitest";

import type { Task } from "../types.ts";
import { handoffMessage } from "./handoff-message.ts";

const task = {
  id: "task-one",
  title: "Review authentication",
  provider: "claude",
  status: "completed",
  repository: "/repo/auth",
  revision: "feature/auth",
  branch: "agent/task-one",
  description: "Review authentication handlers.",
  reply: { text: "Latest reply." },
} as Task;

describe("handoffMessage", () => {
  test("a selected reply includes its exact identity and text instead of the latest reply", () => {
    const message = handoffMessage(
      task,
      { kind: "reply", id: 'older-"reply' },
      "Earlier response about session cookies.",
    );

    expect(message).toContain(JSON.stringify('older-"reply'));
    expect(message).toContain("Earlier response about session cookies.");
    expect(message).not.toContain("Latest reply.");
    expect(message).toContain('task_id="task-one"');
    expect(message).toContain("list_messages");
    expect(message).toContain("next_cursor");
    expect(message).toContain(task.repository);
    expect(message).toContain(task.branch);
  });

  test("missing selected context directs retrieval without substituting the latest reply", () => {
    const message = handoffMessage(task, { kind: "reply", id: "old-reply" });

    expect(message).toContain("old-reply");
    expect(message).toContain("list_messages");
    expect(message).not.toContain("Latest reply.");
  });

  test("a file handoff keeps the path and limits the excerpt to 5000 characters", () => {
    const message = handoffMessage(
      task,
      { kind: "file", path: "huge.ts" },
      "x".repeat(5001),
    );

    expect(message).toContain("huge.ts");
    expect(message).toContain("x".repeat(5000));
    expect(message).not.toContain("x".repeat(5001));
    expect(message).toContain("get_changed_file");
  });

  test("scoped changes name the turn and read that scope", () => {
    const message = handoffMessage(
      { ...task, turn: 3 },
      { kind: "changes", scope: "turn" },
      "src/a.ts +2 −1",
    );

    expect(message).toContain("turn 3");
    expect(message).toContain("get_changes");
    expect(message).toContain('scope="turn"');
    expect(message).toContain("src/a.ts +2 −1");
  });

  test("whole-task handoff retains the latest reply and task description", () => {
    const message = handoffMessage(task);

    expect(message).toContain(task.description);
    expect(message).toContain("Latest reply.");
    expect(message).toContain("send_message");
  });
});
