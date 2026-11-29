import { expect, it } from "vitest";

import type {
  Provider,
  RunContext,
} from "../../../../core/service/features/providers/types.ts";
import {
  eventData,
  pendingInput,
  setup,
  TestProvider,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { codexTaskPolicy } from "../configuration/task-policy.ts";
import { nativeInput } from "./input.ts";

it("replays human-only command input once and rejects grants outside the profile", async () => {
  const disconnected = new AbortController();
  const reconnect = Promise.withResolvers<void>();
  const outcomes: unknown[] = [];

  const params = {
    threadId: "thread",
    turnId: "turn",
    itemId: "item",
    kind: "humanCommand",
    command: "echo fixture",
    availableDecisions: ["accept", "decline"],
  };

  async function run(ctx: RunContext) {
    ctx.execution?.save({ dispatched: true });

    await nativeInput(
      ctx,
      "item/commandExecution/requestApproval",
      params,
      17,
      disconnected.signal,
    ).catch(() => undefined);

    await reconnect.promise;

    for (let i = 0; i < 2; i++) {
      outcomes.push(
        await nativeInput(
          ctx,
          "item/commandExecution/requestApproval",
          params,
          17,
          ctx.signal,
        ),
      );
    }

    outcomes.push(
      await nativeInput(
        ctx,
        "item/permissions/requestApproval",
        { permissions: { network: { enabled: true } } },
        18,
        ctx.signal,
      ),
    );

    outcomes.push(
      await nativeInput(
        ctx,
        "item/commandExecution/requestApproval",
        { ...params, additionalPermissions: { network: { enabled: true } } },
        19,
        ctx.signal,
      ),
    );

    return { reply: "Done" };
  }

  const worker: Provider = {
    id: "codex",
    taskPolicy: codexTaskPolicy,
    capabilities: new TestProvider().capabilities,
    run,
    recover: run,
  };

  const { c, repo, store } = await setup(worker);

  c.settings.update("alice", {
    set: { approvals: { decider: "parent_agent" } },
  });

  const t = await c.start("alice", {
    provider: "codex",
    repository: repo,
    description: "Fixture",
  });

  await until(() => !!store.get(t.id, "alice").pending_input);
  const first = pendingInput(store, t.id);
  expect(first.required_decider).toBe("user");

  expect(() =>
    c.input("alice", t.id, first.id, true, undefined, undefined, "parent"),
  ).toThrow(/user approval/);

  disconnected.abort();
  await until(() => !store.get(t.id, "alice").pending_input);
  expect(() => c.input("alice", t.id, first.id, true)).toThrow(/stale/);
  reconnect.resolve();
  await until(() => !!store.get(t.id, "alice").pending_input);

  expect(pendingInput(store, t.id)).toMatchObject({
    id: first.id,
    required_decider: "user",
  });

  c.input("alice", t.id, first.id, true);
  await until(() => store.get(t.id, "alice").status === "completed");

  expect(outcomes).toEqual([
    { decision: "accept" },
    { decision: "accept" },
    { permissions: {}, scope: "turn" },
    { decision: "decline" },
  ]);

  expect(eventData(store, t.id, "agent.input_required")).toHaveLength(1);

  expect(eventData(store, t.id, "agent.input_decision")).toMatchObject([
    { authority: "user", approved: true },
  ]);
});
