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

  record(
    ctx,
    { type: "fileChange", id: "item", status: "completed", changes },
    false,
  );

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
    ["before", "tool"],
    ["after", "tool"],
    ["missing", "tool"],
  ]);

  expect(JSON.stringify(ctx.emit.mock.calls)).not.toContain("worker line");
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

  for (const [action, content] of [
    [{ type: "search", queries: ["first", "second"] }, "first\nsecond"],
    [
      { type: "openPage", url: "https://example.com/" },
      "Open page · https://example.com/",
    ],
  ] as const) {
    record(ctx, { ...item, action }, true);

    expect(ctx.emit.mock.lastCall?.[1]).toEqual({
      id: "search",
      name: "Web search",
      preview: "text",
      content,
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
      filter: { password: "private-nested" },
      long: "private-".repeat(300),
    },
    result: {
      _meta: { private: true },
      structuredContent: { secret: "private-result" },
      content: [
        { type: "image", data: "private-image" },
        { type: "resource", resource: { text: "private-resource" } },
        { type: "text", text: "Bearer private-token" },
        { type: "text", text: '{"password":"private-password","count":2}' },
        { type: "text", text: "cache hit ".repeat(250) + "private-tail" },
      ],
    },
    status: "completed",
  };

  record(ctx, item, true);

  expect(ctx.emit.mock.lastCall?.[1]).toEqual({
    id: "lookup",
    name: "cache/lookup",
    input: { key: "storage" },
    error: false,
    preview: "text",
    content:
      ('Bearer [redacted]\n{"count":2}\n' + "cache hit ".repeat(250)).slice(
        0,
        1500,
      ) + "… (truncated)",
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
