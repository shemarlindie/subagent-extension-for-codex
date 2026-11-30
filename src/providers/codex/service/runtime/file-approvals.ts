import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

export const patchFile = z.object({
  path: z.string().min(1),
  kind: z.discriminatedUnion("type", [
    z.object({ type: z.literal("add") }),
    z.object({ type: z.literal("delete") }),
    z.object({ type: z.literal("update"), move_path: z.string().nullish() }),
  ]),
});

export type PatchFile = z.infer<typeof patchFile>;

type PatchState = { patches?: Record<string, PatchFile[]> };

const fileItem = z.object({
  id: z.string(),
  type: z.literal("fileChange"),
  changes: z.unknown(),
});

export function patchKey(
  turnId: unknown,
  itemId: unknown,
  childThread?: string,
) {
  return JSON.stringify(
    childThread ? [childThread, turnId, itemId] : [turnId, itemId],
  );
}

/** Approval callbacks omit the files. Keep their names until the native patch settles, including on reconnect. */
export function trackPatch(
  state: PatchState,
  method: string,
  params: Record<string, unknown>,
  childThread?: string,
) {
  if (method === "item/fileChange/patchUpdated") {
    return saveFiles(
      state,
      patchKey(params.turnId, params.itemId, childThread),
      params.changes,
    );
  }

  if (method !== "item/started" && method !== "item/completed") return false;
  const parsed = fileItem.safeParse(params.item);
  if (!parsed.success) return false;
  const key = patchKey(params.turnId, parsed.data.id, childThread);

  if (method === "item/started") {
    return saveFiles(state, key, parsed.data.changes);
  }

  if (!state.patches?.[key]) return false;
  delete state.patches[key];

  return true;
}

function saveFiles(state: PatchState, key: string, changes: unknown) {
  const files = z.array(patchFile).safeParse(changes);
  const targets = files.success ? files.data : [];
  if (isDeepStrictEqual(state.patches?.[key], targets)) return false;
  state.patches ??= {};
  state.patches[key] = targets;

  return true;
}
