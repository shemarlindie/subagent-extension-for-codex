import { expect, it } from "vitest";

import { trackPatch, type PatchFile } from "./file-approvals.ts";

it("keeps the targets of a pending native patch until it settles", () => {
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
  trackPatch(state, "item/started", event);
  expect(state.patches[key]).toEqual([target]);

  trackPatch(state, "item/fileChange/patchUpdated", {
    ...update,
    changes: [{ path: "unverified" }],
  });

  expect(state.patches[key]).toEqual([]);
  trackPatch(state, "item/completed", event);
  expect(state.patches[key]).toBeUndefined();
});
