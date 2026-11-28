import assert from "node:assert/strict";

import { test } from "vitest";

import { startSchema, type Task } from "../../../../core/shared/tasks/model.ts";
import { draftRow, spentBudget } from "./chat-model.ts";

function failedBudgetTask(patch: Partial<Task> = {}): Task {
  return {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Continue the task",
      budget: { max_cost_usd: 2, max_runtime_minutes: 20 },
    }),
    id: "task-1",
    title: "Continue the task",
    owner: "owner",
    created_by: "user",
    status: "failed",
    error_code: "cost_budget_exhausted",
    created_at: "",
    updated_at: "",
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 2,
    runtime_ms: 10 * 60_000,
    cost_usd: 1,
    ...patch,
  };
}

test("budget usage handles completed tasks, provider failures and spent limits", () => {
  assert.equal(
    spentBudget(failedBudgetTask({ status: "completed" })),
    undefined,
  );

  assert.deepEqual(spentBudget(failedBudgetTask({ cost_usd: 1.97 })), {
    cost: { used: 1.97, allowed: 2 },
  });

  assert.deepEqual(
    spentBudget(
      failedBudgetTask({
        error_code: "runtime_budget_exhausted",
        runtime_ms: 20 * 60_000,
      }),
    ),
    { runtime: { usedMinutes: 20, allowedMinutes: 20 } },
  );

  assert.equal(
    spentBudget(
      failedBudgetTask({
        error_code: undefined,
        error: "Could not read the cost budget configuration.",
      }),
    ),
    undefined,
  );

  assert.equal(
    spentBudget(failedBudgetTask({ status: "running", cost_usd: 9 })),
    undefined,
  );
});

test("a raised budget clears only its matching failure for that turn", () => {
  const updated = failedBudgetTask({
    budget_raised_for_turn: { turn: 2, cost: true },
  });

  assert.equal(spentBudget(updated), undefined);

  const runtimeRaised = failedBudgetTask({
    budget_raised_for_turn: { turn: 2, runtime: true },
  });

  assert.deepEqual(spentBudget(runtimeRaised), {
    cost: { used: 1, allowed: 2 },
  });

  const laterTurn = failedBudgetTask({
    budget_raised_for_turn: { turn: 1, cost: true },
  });

  assert.deepEqual(spentBudget(laterTurn), {
    cost: { used: 1, allowed: 2 },
  });

  const overNewLimit = failedBudgetTask({
    budget_raised_for_turn: { turn: 2, cost: true },
    cost_usd: 2.5,
    runtime_ms: 22 * 60_000,
  });

  assert.deepEqual(spentBudget(overNewLimit), {
    cost: { used: 2.5, allowed: 2 },
    runtime: { usedMinutes: 22, allowedMinutes: 20 },
  });
});

test("a listed draft row shows finished paragraphs only, and none before the first", () => {
  const listed = (text: string) => ({
    ...failedBudgetTask({ status: "running" }),
    draft: { message_id: "m", text },
  });

  assert.equal(draftRow(listed("Still writing"), undefined), undefined);

  assert.equal(
    draftRow(listed("Done.\n\nStill wri"), undefined)?.message.text,
    "Done.",
  );
});

test("a followed draft row shows the paragraphs the follower kept", () => {
  const task = failedBudgetTask({ status: "running" });
  const draft = { task: task.id, message_id: "m", text: "Done." };

  assert.equal(draftRow(task, draft)?.message.text, "Done.");
});
