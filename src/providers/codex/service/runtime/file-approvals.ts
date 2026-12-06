import { z } from "zod";

import { nativeItemKey } from "./native-history.ts";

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

/** Approval callbacks omit the files. Keep their names until the native patch settles. */
export function trackPatch(
  state: PatchState,
  method: string,
  params: Record<string, unknown>,
) {
  if (method === "item/fileChange/patchUpdated") {
    const key = nativeItemKey(params.threadId, params.turnId, params.itemId);
    saveFiles(state, key, params.changes);

    return;
  }

  if (method !== "item/started" && method !== "item/completed") return;
  const parsed = fileItem.safeParse(params.item);
  if (!parsed.success) return;
  const key = nativeItemKey(params.threadId, params.turnId, parsed.data.id);

  if (method === "item/started") saveFiles(state, key, parsed.data.changes);
  else delete state.patches?.[key];
}

function saveFiles(state: PatchState, key: string, changes: unknown) {
  const files = z.array(patchFile).safeParse(changes);
  state.patches ??= {};
  state.patches[key] = files.success ? files.data : [];
}
