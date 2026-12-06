import { expect, it, vi } from "vitest";

import {
  input,
  setup,
  TestProvider,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { executionState } from "../runtime/task-server.ts";
import { requireCheckpoint } from "../runtime/turn-context.ts";
import { nativeReporting } from "./calls.ts";

it("rolls back a failed visual and replays the committed result after decoding the checkpoint", async () => {
  const worker = Object.assign(new TestProvider(), {
    executionCheckpoint: true as const,
  });

  const { c, store, repo } = await setup(worker);
  const finished = Promise.withResolvers<void>();

  vi.spyOn(worker, "run").mockImplementation(async (ctx) => {
    try {
      const state = executionState.parse({
        owner: { key: "00000000-0000-4000-8000-000000000000" },
        policy: { model: "fixture" },
        observed: [],
        promptId: "prompt",
        dispatched: true,
      });

      const call = {
        tool: "subx_show_visual",
        callId: "call",
        arguments: { title: "Marker", code: "<svg/>" },
      };

      requireCheckpoint(ctx);
      const reporting = nativeReporting(ctx, state);

      store.database.client.exec(
        "CREATE TRIGGER fail_visual BEFORE INSERT ON events WHEN NEW.type = 'agent.visual' BEGIN SELECT RAISE(ABORT, 'visual write failed'); END",
      );

      expect(() => reporting.call(call)).toThrow(/visual write failed/);
      expect(ctx.task.visuals).toBeUndefined();
      expect(state.reports).toBeUndefined();
      store.database.client.exec("DROP TRIGGER fail_visual");
      const response = reporting.call(call);
      expect(response?.contentItems[0]?.text).toEqual("Shown as visual 1.");

      const restored = executionState.parse(
        store.get(ctx.task.id, ctx.task.owner).execution?.state,
      );

      const replay = nativeReporting(ctx, restored);
      expect(replay.call(call)).toEqual(response);

      expect(() =>
        replay.call({
          ...call,
          arguments: { ...call.arguments, title: "Changed" },
        }),
      ).toThrow(/changed on replay/);

      reporting.call({
        tool: "subx_wrap_up",
        callId: "wrap",
        arguments: { recap: "Done." },
      });

      expect(store.get(ctx.task.id, ctx.task.owner).execution?.wrap_up).toEqual(
        { recap: "Done." },
      );

      finished.resolve();
    } catch (error) {
      finished.reject(error);
    }

    return { reply: "Done" };
  });

  const task = await c.start("alice", input(repo));
  await finished.promise;
  await until(() => store.get(task.id, "alice").status === "completed");

  expect(
    store
      .events(task.id, "alice")
      .filter((event) => event.type === "agent.visual"),
  ).toHaveLength(1);
});
