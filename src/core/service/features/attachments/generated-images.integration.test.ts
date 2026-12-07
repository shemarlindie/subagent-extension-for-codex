import assert from "node:assert/strict";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { task } from "../../../../../dev/service/fixture-provider-test-helpers.ts";
import { callTool } from "../../platform/server/tools.ts";
import { setup, TestProvider } from "../tasks/runtime/control-test-harness.ts";

// A complete 1x1 PNG, including its image data and end marker.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==",
  "base64",
);

test("generated image reads serve only the recorded image inside the worker's image folder", async () => {
  const provider = new TestProvider();
  const { c, store, dir } = await setup(provider);
  const images = join(dir, "home", "generated_images");
  Object.assign(provider, { generatedImages: () => images });

  const [first, second] = [task("first"), task("second")];
  store.save(first);
  store.save(second);
  const image = join(images, "thread", "image.png");
  await mkdir(join(images, "thread"), { recursive: true });
  await writeFile(image, png);
  const outside = join(dir, "outside.png");
  await writeFile(outside, png);

  const tool = (path: string, generated = true) => ({
    name: "Generate image",
    input: { path },
    ...(generated && { generated_image: true as const }),
  });

  store.event(first, "tool.completed", { id: "image", ...tool(image) });
  store.event(first, "tool.completed", { id: "viewed", ...tool(image, false) });
  store.event(second, "tool.completed", { id: "outside", ...tool(outside) });

  const read = (task_id: string, tool_id: string) =>
    callTool(
      c,
      "alice",
      "app_get_generated_image",
      { task_id, tool_id },
      "user",
    );

  const path = (task_id: string, tool_id: string) =>
    callTool(
      c,
      "alice",
      "app_get_generated_image_path",
      { task_id, tool_id },
      "user",
    );

  assert.deepEqual(await read("first", "image"), {
    state: "present",
    encoding: "base64",
    mime_type: "image/png",
    content: png.toString("base64"),
  });

  assert.deepEqual(await path("first", "image"), {
    path: await realpath(image),
  });

  // Another task's tool and a tool that only viewed the image.
  await assert.rejects(read("second", "image"), /no generated image/);
  await assert.rejects(read("first", "viewed"), /no generated image/);
  await assert.rejects(path("second", "outside"), /outside the worker's/);

  await rm(image);
  await assert.rejects(read("first", "image"), /image is gone/);
});
