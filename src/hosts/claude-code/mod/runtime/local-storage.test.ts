import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { localStorageOver } from "./local-storage.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("sessions open at once keep each other's saved items", async () => {
  const store = new Map<string, unknown>();

  const host = {
    storedKeys: () => Promise.resolve([...store.keys()]),
    load: (key: string) => Promise.resolve(store.get(key)),
    save: async (key: string, value: unknown) => void store.set(key, value),
    forget: async (key: string) => void store.delete(key),
    log: () => {},
  };

  const first = await localStorageOver(host);
  first.setItem("sent", "Draft");
  await vi.runAllTimersAsync();
  const second = await localStorageOver(host);

  first.setItem("a", "From the first");
  first.removeItem("sent");
  await vi.runAllTimersAsync();
  second.setItem("b", "From the second");
  await vi.runAllTimersAsync();

  const reopened = await localStorageOver(host);
  expect(reopened.getItem("a")).toBe("From the first");
  expect(reopened.getItem("b")).toBe("From the second");
  expect(reopened.getItem("sent")).toBeNull();
});
