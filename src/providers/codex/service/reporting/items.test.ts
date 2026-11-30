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
