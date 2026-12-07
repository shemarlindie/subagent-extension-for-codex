import assert from "node:assert/strict";

import { test } from "vitest";

import type { ProviderCommand } from "../../../shared/providers/types.ts";
import { CommandCache } from "./command-cache.ts";

const CAP = 32;

/** Reads keys through one cache, counting each key's discoveries. */
function harness() {
  const cache = new CommandCache();
  const counts = new Map<string, number>();

  const read = (key: string) =>
    cache.get(key, () => {
      counts.set(key, (counts.get(key) ?? 0) + 1);

      return Promise.resolve<ProviderCommand[]>([]);
    });

  return { cache, counts, read };
}

test("past the cap, the least recently read key is dropped and discovered again", async () => {
  const { counts, read } = harness();

  await read("recent");
  for (let i = 1; i < CAP; i++) await read(`key-${i}`);
  await read("recent");
  await read("overflow");

  await read("recent");
  assert.equal(counts.get("recent"), 1);

  await read("key-1");
  assert.equal(counts.get("key-1"), 2);
});

test("concurrent reads share one discovery that still resolves after eviction", async () => {
  const { cache, read } = harness();
  const commands: ProviderCommand[] = [];
  let finish!: (value: ProviderCommand[]) => void;
  let discoveries = 0;

  const discover = () => {
    discoveries++;

    return new Promise<ProviderCommand[]>((resolve) => (finish = resolve));
  };

  const first = cache.get("pending", discover);
  const second = cache.get("pending", discover);
  for (let i = 0; i < CAP; i++) await read(`key-${i}`);
  finish(commands);

  assert.equal(discoveries, 1);
  assert.equal(await first, commands);
  assert.equal(await second, commands);

  void cache.get("pending", discover);
  assert.equal(discoveries, 2);
});
