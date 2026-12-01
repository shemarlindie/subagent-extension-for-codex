import { expect, it, vi } from "vitest";

import { recordNativeItem } from "./items.ts";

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

  recordNativeItem(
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
    aggregatedOutput: "x".repeat(2000) + "end marker",
  };

  recordNativeItem(ctx, item, false);
  expect(ctx.emit.mock.lastCall?.[1]).not.toHaveProperty("content");
  recordNativeItem(ctx, item, true);

  expect(ctx.emit.mock.lastCall?.[1]).toMatchObject({
    content: item.aggregatedOutput,
  });

  expect(ctx.emit.mock.lastCall?.[1]).not.toHaveProperty("preview");

  recordNativeItem(
    ctx,
    { ...item, commandActions: [{ type: "unknown" }] },
    false,
  );

  expect(ctx.emit.mock.lastCall?.[1]).toMatchObject({
    preview: "tail",
    content: "… (truncated)\n" + "x".repeat(1490) + "end marker",
  });
});

it("keeps the reported search details when the display query is abbreviated", () => {
  const ctx = { emit: vi.fn(), fileChanged: vi.fn(), editUnrecorded: vi.fn() };

  for (const [action, expected] of [
    [
      { type: "search", query: null, queries: ["first", "second"] },
      "first\nsecond",
    ],
    [
      { type: "openPage", url: "https://example.com/" },
      "Open page · https://example.com/",
    ],
  ] as const) {
    recordNativeItem(
      ctx,
      {
        id: "search",
        type: "webSearch",
        action,
        query: "fallback",
        raw: "private",
      },
      true,
    );

    expect(ctx.emit.mock.lastCall?.[1]).toEqual({
      id: "search",
      name: "Web search",
      preview: "text",
      content: expected,
    });
  }
});
