import { expect, test, vi } from "vitest";

import { LocalState } from "./local-state.ts";
import { removeStaleRequests, RequestFile } from "./request-file.ts";

const request = {
  id: "one",
  kind: "permission",
  tool: "Write",
  input: { content: "private" },
} as const;

test("an answer elsewhere removes a late write without dropping the next review", async () => {
  const first = Promise.withResolvers<string>();

  const host = {
    writeDataFile: vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue("next.json"),
    removeFile: vi.fn(async () => {}),
    redraw: vi.fn(),
  };

  const file = new RequestFile(host, new LocalState(host.redraw, vi.fn()));
  file.load(request);
  file.retain(undefined);
  const next = { ...request, id: "two" };
  file.load(next);
  first.resolve("first.json");
  await first.promise;

  expect(host.removeFile.mock.calls).toEqual([["first.json"]]);
  expect(file.load(next).value).toBe("next.json");
  await file.clear();
  expect(host.removeFile).toHaveBeenLastCalledWith("next.json");
});

test("two panes reviewing the same request can close independently", async () => {
  const host = {
    writeDataFile: vi.fn(async (path: string) => path),
    removeFile: vi.fn(async () => {}),
    redraw: vi.fn(),
  };

  const pane = () =>
    new RequestFile(host, new LocalState(host.redraw, vi.fn()));

  const first = pane();
  const second = pane();
  first.load(request);
  second.load(request);
  await first.clear();
  const link = second.load(request).value;
  expect(link).toBeDefined();
  expect(host.removeFile).not.toHaveBeenCalledWith(link);
  await second.clear();
  expect(host.removeFile).toHaveBeenCalledWith(link);
});

test("startup only removes old request copies", async () => {
  const old = { name: crypto.randomUUID() + ".json", path: "old", mtimeMs: 0 };
  const removeFile = vi.fn(async () => {});

  await removeStaleRequests({
    listDataFiles: async () => [
      old,
      {
        ...old,
        name: crypto.randomUUID() + ".json",
        path: "open",
        mtimeMs: Date.now(),
      },
      { ...old, name: "keep.json", path: "unrelated" },
    ],
    removeFile,
  });

  expect(removeFile.mock.calls).toEqual([["old"]]);
});
