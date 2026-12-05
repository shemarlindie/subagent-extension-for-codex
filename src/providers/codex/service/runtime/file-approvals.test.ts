import { expect, it } from "vitest";

import { trackPatch, type PatchFile } from "./file-approvals.ts";

it("checkpoints the targets of a pending native patch until it settles", () => {
  const state = { patches: {} as Record<string, PatchFile[]> };
  const target = { path: "a.txt", kind: { type: "add" } };

  const item = {
    type: "fileChange",
    id: "patch",
    changes: [{ ...target, diff: "+line" }],
  };

  const scope = { threadId: "root", turnId: "turn" };
  const event = { ...scope, item };
  const update = { ...scope, itemId: item.id, changes: [target] };
  const key = JSON.stringify([scope.threadId, scope.turnId, item.id]);
  expect(trackPatch(state, "item/started", event)).toBe(true);
  expect(state.patches[key]).toEqual([target]);
  expect(trackPatch(state, "item/fileChange/patchUpdated", update)).toBe(false);

  expect(
    trackPatch(state, "item/fileChange/patchUpdated", {
      ...update,
      changes: [{ path: "unverified" }],
    }),
  ).toBe(true);

  expect(state.patches[key]).toEqual([]);
  expect(trackPatch(state, "item/completed", event)).toBe(true);
  expect(state.patches[key]).toBeUndefined();
});
