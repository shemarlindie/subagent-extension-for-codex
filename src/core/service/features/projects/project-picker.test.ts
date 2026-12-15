import assert from "node:assert/strict";

import { expect, test, vi } from "vitest";

import { browseFiles, browseProject } from "./project-picker.ts";

type Execute = NonNullable<Parameters<typeof browseProject>[0]>["execute"];

// The picker reads stdout without using the child process handle.
function picker(stdout: string | Promise<string>) {
  const execute = vi.fn(async () => ({ stdout: await stdout, stderr: "" }));

  return { platform: "darwin", execute: execute as unknown as Execute };
}

test("folder selection preserves spaces and returns null on cancellation", async () => {
  const repository = "/repo/ project with spaces /";

  assert.deepEqual(await browseProject(picker(repository + "\n")), {
    repository,
  });

  assert.deepEqual(await browseProject(picker("\n")), { repository: null });
});

test("file selection preserves literal paths and treats cancellation as no files", async () => {
  const files = ["/repo/a 'β'", "/repo/a\nline "];

  assert.deepEqual(await browseFiles(picker(files.join("\0") + "\n")), files);
  assert.deepEqual(await browseFiles(picker("\n")), []);
});

test("unsupported hosts reject browsing without opening a picker", async () => {
  const { execute } = picker("");
  await assert.rejects(browseProject({ platform: "linux", execute }));
  expect(execute).not.toHaveBeenCalled();
});

test("picker rejects overlapping requests and releases its lock after errors", async () => {
  const choice = Promise.withResolvers<string>();
  const pending = browseProject(picker(choice.promise));

  await assert.rejects(browseFiles(picker("/repo/second\n")));

  const error = new Error("osascript failed");
  choice.reject(error);
  await assert.rejects(pending, error);

  assert.deepEqual(await browseProject(picker("/repo/retry\n")), {
    repository: "/repo/retry",
  });
});
