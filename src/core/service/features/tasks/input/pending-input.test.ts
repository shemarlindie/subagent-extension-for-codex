import { expect, onTestFinished, test, vi } from "vitest";

import { task as runningTask } from "../../../../shared/tasks/activity/activity-timeline-test-harness.ts";
import type { ProviderTaskPolicy } from "../../providers/task-policy.ts";
import { captureTiming } from "../runtime/timing-test-harness.ts";
import { Store } from "../storage/store.ts";
import { PendingInput } from "./pending-input.ts";

/** Lets pending requests take their turn without moving the clock. */
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

async function setup() {
  const timing = await captureTiming();
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
  const store = new Store(":memory:");
  onTestFinished(() => store.close());

  const task = runningTask("running");
  store.save(task);

  const policy = {
    inputKind: () => "permission",
    decideInput: () => undefined,
  } as unknown as ProviderTaskPolicy;

  const input = new PendingInput(
    task,
    store,
    policy,
    new AbortController().signal,
  );

  return {
    input,
    task,
    store,
    timing,
    step: (ms: number) => vi.advanceTimersByTime(ms),
  };
}

test("a queued request aborted behind a shown one keeps the shown request's wait", async () => {
  const { input, task, timing, step } = await setup();
  const first = input.request("Bash", {}, undefined);
  const abort = new AbortController();
  const second = input.request("Bash", {}, abort.signal);
  await settle();
  expect(task.pending_input?.tool).toBe("Bash");

  step(10);
  abort.abort();
  await expect(second).rejects.toThrow("Input interrupted");
  expect(input.waitedMs).toBe(10);

  step(20);
  input.submit({ approved: true }, "user");
  await expect(first).resolves.toEqual({ approved: true });
  expect(input.waitedMs).toBe(30);

  expect(await timing.records("input_wait")).toEqual([
    expect.objectContaining({
      task_id: task.id,
      turn: task.turn,
      input_kind: "permission",
      outcome: "aborted",
      duration_ms: 0,
      queued_ms: 10,
    }),
    expect.objectContaining({
      outcome: "success",
      duration_ms: 30,
      queued_ms: 0,
    }),
  ]);
});

test("serialized requests add their user waits without overlap", async () => {
  const { input, task, timing, step } = await setup();
  const first = input.request("Bash", {}, undefined);
  const second = input.request("Bash", {}, undefined);
  await settle();
  expect(task.pending_input?.tool).toBe("Bash");

  step(5);
  input.submit({ approved: true }, "user");
  await first;
  // The next request is shown once the first one's slot is released.
  await settle();
  expect(task.pending_input?.tool).toBe("Bash");
  step(7);
  input.submit({ approved: false }, "user");
  await second;

  expect(input.waitedMs).toBe(12);

  expect(
    (await timing.records("input_wait")).map(({ duration_ms, queued_ms }) => ({
      duration_ms,
      queued_ms,
    })),
  ).toEqual([
    { duration_ms: 5, queued_ms: 0 },
    { duration_ms: 7, queued_ms: 5 },
  ]);
});

test("cancelling shown requests clears them and lets the next request take its turn", async () => {
  const { input, store, task } = await setup();
  const firstSignal = new AbortController();
  const secondSignal = new AbortController();
  const first = input.request("Bash", {}, firstSignal.signal);
  const second = input.request("Read", {}, secondSignal.signal);
  await settle();
  expect(task.pending_input?.tool).toBe("Bash");
  firstSignal.abort();
  await expect(first).rejects.toThrow("Input interrupted");
  await settle();
  expect(task.pending_input?.tool).toBe("Read");

  secondSignal.abort();
  await expect(second).rejects.toThrow("Input interrupted");
  const saved = store.get(task.id, task.owner);
  expect(saved.status).toBe("running");
  expect(saved.pending_input).toBeUndefined();
  expect(saved.waiting_reason).toBeUndefined();

  expect(() => input.submit({ approved: true }, "user")).toThrow(
    "No active input request",
  );
});

test("failed writes allow the same native request to be shown and answered again", async () => {
  const { input, store, task } = await setup();

  task.execution = {
    turn: task.turn,
    sent_before: 0,
    owner: task.owner,
    deadline: null,
  };

  store.save(task);
  const replay = { key: "turn:command", required_decider: "user" } as const;
  const request = () => input.request("Bash", {}, undefined, undefined, replay);
  const events = vi.spyOn(store, "event");

  const fail = () => {
    throw new Error("write failed");
  };

  events.mockImplementationOnce(fail);
  await expect(request()).rejects.toThrow("write failed");
  expect(task.execution?.inputs).toBeUndefined();
  expect(task.pending_input).toBeUndefined();

  const pending = request();
  await settle();
  const id = task.pending_input?.id;
  expect(id).toBeDefined();
  events.mockImplementationOnce(fail);

  expect(() => input.submit({ approved: true }, "user")).toThrow(
    "write failed",
  );

  expect(task.pending_input?.id).toBe(id);
  expect(task.execution?.inputs?.[0]?.answer).toBeUndefined();
  input.submit({ approved: true }, "user");
  await expect(pending).resolves.toEqual({ approved: true });
  await expect(request()).resolves.toEqual({ approved: true });

  expect(store.get(task.id, task.owner).execution?.inputs).toEqual([
    { ...replay, id, answer: { approved: true } },
  ]);
});
