import { expect, it, vi } from "vitest";

import { nativeTool, recordNativeItem } from "./items.ts";

function record(
  ctx: Parameters<typeof recordNativeItem>[0],
  item: Parameters<typeof nativeTool>[0],
  fullEvents: boolean,
) {
  recordNativeItem(ctx, item, fullEvents, nativeTool(item, new Map()));
}

it("keeps patch contents out of activity and distinguishes native hunks from incomplete paths", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };

  const changes = [
    { path: "add", kind: { type: "add" }, diff: "new\n" },
    { path: "future", kind: { type: "unfamiliar" }, diff: "private" },
    { kind: { type: "unfamiliar" }, diff: "private" },
    { path: "delete", kind: { type: "delete" }, diff: "old\n" },
    {
      path: "update",
      kind: { type: "update" },
      diff: "@@ -1 +1,2 @@\n user line\n+worker line\n",
    },
    {
      path: "before",
      kind: { type: "update", move_path: "after" },
      diff: "\nMoved to: after",
    },
    { path: "missing", kind: { type: "update" } },
  ];

  const item = { type: "fileChange", id: "item", status: "completed", changes };
  const paths = ["add", "future", "delete", "update", "before", "missing"];
  expect(nativeTool(item, new Map())?.input).toEqual({ path: "add", paths });
  record(ctx, item, false);

  expect(
    ctx.fileChanged.mock.calls.map(([edit]) => [
      edit.path,
      edit.hunks[0].lines,
    ]),
  ).toEqual([
    ["add", ["+new"]],
    ["delete", ["-old"]],
    ["update", [" user line", "+worker line"]],
  ]);

  expect(ctx.editUnrecorded.mock.calls).toEqual([
    ["future", "tool"],
    ["before", "tool"],
    ["after", "tool"],
    ["missing", "tool"],
  ]);

  expect(ctx.emit.mock.lastCall?.[1]).toEqual({
    id: "item",
    name: "Apply patch",
    error: false,
    input: { paths },
  });
});

it("bounds the shell preview and only records read output with full events", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };

  const item = {
    id: "shell",
    type: "commandExecution",
    status: "completed",
    commandActions: [{ type: "read" }],
    // The tail starts inside the emoji.
    aggregatedOutput: "prefix😀" + "x".repeat(1489) + "end marker",
  };

  record(ctx, item, false);
  expect(ctx.emit.mock.lastCall?.[1]).not.toHaveProperty("content");
  record(ctx, item, true);

  expect(ctx.emit.mock.lastCall?.[1]).toMatchObject({
    content: item.aggregatedOutput,
  });

  expect(ctx.emit.mock.lastCall?.[1]).not.toHaveProperty("preview");

  record(ctx, { ...item, commandActions: [{ type: "unknown" }] }, false);

  expect(ctx.emit.mock.lastCall?.[1]).toMatchObject({
    preview: "tail",
    content: "… (truncated)\n" + "x".repeat(1489) + "end marker",
  });
});

it("records the native web action when the display query is abbreviated", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };

  const item = {
    id: "search",
    type: "webSearch",
    query: "first ...",
    raw: "private",
  };

  for (const [action, fields] of [
    [
      { type: "search", queries: ["first", "second"] },
      { input: { query: "first · second" } },
    ],
    [
      { type: "openPage", url: "https://example.com/" },
      { preview: "text", content: "Open page · https://example.com/" },
    ],
  ] as const) {
    record(ctx, { ...item, action }, true);

    expect(ctx.emit.mock.lastCall?.[1]).toEqual({
      id: "search",
      name: "Web search",
      ...fields,
    });
  }
});

it("redacts and bounds MCP details before recording even full events", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };

  const item = {
    id: "lookup",
    type: "mcpToolCall",
    server: "cache",
    tool: "lookup",
    arguments: {
      key: "storage",
      api_key: "private-key",
      private_key: "private-pem",
      passphrase: "private-pass",
      filter: { password: "private-nested" },
      long: "private-".repeat(300),
      order_id: Number.MAX_SAFE_INTEGER + 2,
      limit: 3,
    },
    result: {
      _meta: { private: true },
      structuredContent: { secret: "private-result" },
      content: [
        { type: "image", data: "private-image" },
        { type: "resource", resource: { text: "private-resource" } },
        { type: "text", text: "Bearer private-token" },
        {
          type: "text",
          text: '{"password":"private-password","private_key":"private-pem","id":9007199254740993}',
        },
        {
          type: "text",
          text: "Preview data:text/plain;charset=utf-8;base64,cHJpdmF0ZQ==",
        },
        { type: "text", text: "[404] /documents/example was not found" },
        { type: "text", text: "[ERROR]: resource not found" },
        {
          type: "text",
          text: JSON.stringify(["data:text/plain,private", "x".repeat(1500)]),
        },
        // A tool can cut its own output short.
        { type: "text", text: '["data:text/plain,private", "cut' },
        { type: "text", text: "cache hit ".repeat(250) + "private-tail" },
      ],
    },
    status: "completed",
  };

  record(ctx, item, true);

  const readable = [
    "Bearer [redacted]",
    '{"id":9007199254740993}',
    "Preview [omitted]",
    "[404] /documents/example was not found",
    "[ERROR]: resource not found",
    "[omitted]",
    "[omitted]",
    "cache hit ".repeat(250),
  ].join("\n");

  expect(ctx.emit.mock.lastCall?.[1]).toEqual({
    id: "lookup",
    name: "cache/lookup",
    input: { key: "storage", limit: 3 },
    error: false,
    preview: "text",
    content: readable.slice(0, 1500) + "… (truncated)",
  });

  record(
    ctx,
    {
      ...item,
      status: "failed",
      error: {
        message:
          '[-32602] Invalid prompt for Bearer private-token. Details: {"password":"private"}',
      },
    },
    true,
  );

  expect(ctx.emit.mock.lastCall?.[1]).toMatchObject({
    error: true,
    content: "[-32602] Invalid prompt for Bearer [redacted] Details: [omitted]",
  });
});

it("records a generated image by its saved path and a failed generation as an error", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };
  const savedPath = "/codex/generated_images/thread/image.png";

  const item = {
    id: "image",
    type: "imageGeneration",
    status: "completed",
    savedPath,
    result: "iVBORw0KGgo",
  };

  record(ctx, item, true);

  expect(ctx.emit.mock.lastCall?.[1]).toEqual({
    id: "image",
    name: "Generate image",
    input: { path: savedPath },
    generated_image: true,
  });

  record(
    ctx,
    {
      ...item,
      status: "failed",
      savedPath: null,
      result: "",
      failure: { type: "usageLimitExceeded", limitId: "images" },
    },
    true,
  );

  expect(ctx.emit.mock.lastCall?.[1]).toEqual({
    id: "image",
    name: "Generate image",
    error: true,
    content: "The image generation usage limit was reached.",
  });
});
