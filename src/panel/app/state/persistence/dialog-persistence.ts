import * as z from "zod";

import type { DialogState } from "../types.ts";

export const persistedDialogIds = [
  "remove-project",
  "project",
  "settings",
  "delegate",
  "permission",
  "handoff",
  "pending_updates",
  "delete_task",
  "archive",
  "file",
  "worktree_remove",
  "worktree_delete_branch",
] as const;

export type PersistedDialogId = (typeof persistedDialogIds)[number];

const taskId = z.string().min(1);
const optionalText = z.string().optional().catch(undefined);

const handoffTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reply"), id: taskId }),
  z.object({ kind: z.literal("file"), path: z.string().min(1) }),
  z.object({ kind: z.literal("artifact"), path: z.string().min(1) }),
  z.object({ kind: z.literal("changes"), scope: z.enum(["task", "turn"]) }),
]);

/** Only these fields identify a dialog across reloads. Server data is read again. */
const reference = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("remove-project"),
    repository: z.string().min(1),
  }),
  z.object({
    kind: z.literal("project"),
    repository: optionalText,
    forNewTask: z.literal(true).optional().catch(undefined),
  }),
  z.object({ kind: z.literal("settings") }),
  z.object({ kind: z.literal("pending-updates") }),
  z.object({
    kind: z.literal("delegate"),
    repository: optionalText,
    revision: optionalText,
  }),
  z.object({ kind: z.literal("respond"), taskId, requestId: optionalText }),
  z.object({
    kind: z.literal("handoff"),
    taskId,
    target: handoffTarget.optional(),
  }),
  z.object({ kind: z.literal("delete"), taskId }),
  z.object({ kind: z.literal("archive"), taskIds: z.array(taskId).min(1) }),
  z.object({ kind: z.literal("file"), taskId, path: z.string() }),
  z.object({
    kind: z.literal("worktree"),
    taskId,
    action: z.enum(["remove", "delete-branch"]),
    files: z.array(z.string()).optional(),
  }),
]);

export type PersistedDialogDraft = Record<string, unknown>;

export type PersistedDialog = z.output<typeof reference> & {
  draft?: PersistedDialogDraft;
};

type PersistableDialog = Exclude<
  DialogState,
  { kind: "attachment" | "draft-attachment" | "remove-missing" }
>;

/** Previews and a reviewed set of missing paths last only until reload. */
export function canPersistDialog(
  dialog: DialogState,
): dialog is PersistableDialog {
  return (
    dialog.kind !== "attachment" &&
    dialog.kind !== "draft-attachment" &&
    dialog.kind !== "remove-missing"
  );
}

/** Projects and tasks persist by identity. The schema selects each dialog's fields. */
export function persistDialog(dialog: PersistableDialog): PersistedDialog {
  return reference.parse({
    ...dialog,
    ...("task" in dialog ? { taskId: dialog.task.id } : {}),
    ...("tasks" in dialog ? { taskIds: dialog.tasks.map(({ id }) => id) } : {}),
    ...(dialog.kind === "respond"
      ? { requestId: dialog.task.pending_input?.id }
      : {}),
    ...(dialog.kind === "remove-project"
      ? { repository: dialog.project.repository }
      : {}),
  });
}

/** Restore a valid dialog even when an optional field or its saved draft is malformed. */
export function parsePersistedDialog(
  value: unknown,
): PersistedDialog | undefined {
  const parsed = reference.safeParse(value);
  if (!parsed.success) return;
  const dialog = parsed.data;

  // A malformed optional hint is treated like an absent one.
  for (const [key, field] of Object.entries(dialog)) {
    if (field === undefined) Reflect.deleteProperty(dialog, key);
  }

  if (dialog.kind === "remove-project") return dialog;
  const draft = (value as { draft?: unknown }).draft;

  return draft && typeof draft === "object" && !Array.isArray(draft)
    ? { ...dialog, draft: draft as PersistedDialogDraft }
    : dialog;
}

/** Keeps the saved dialog stack oldest-to-newest and rejects malformed entries. */
export function parsePersistedDialogs(value: unknown): PersistedDialog[] {
  if (!Array.isArray(value)) return [];

  return value
    .map(parsePersistedDialog)
    .filter((dialog): dialog is PersistedDialog => Boolean(dialog))
    .slice(-8);
}

/** Gives each distinct dialog variant its own short URL flag name. */
export function persistedDialogId(dialog: PersistedDialog): PersistedDialogId {
  switch (dialog.kind) {
    case "respond":
      return "permission";
    case "delete":
      return "delete_task";
    case "pending-updates":
      return "pending_updates";
    case "worktree":
      return dialog.action === "remove"
        ? "worktree_remove"
        : "worktree_delete_branch";
    case "archive":
    case "delegate":
    case "file":
    case "handoff":
    case "project":
    case "remove-project":
    case "settings":
      return dialog.kind;
  }
}

export function sameDialogReference(
  saved: PersistedDialog | undefined,
  current: PersistedDialog,
) {
  // Parsing strips the draft and returns fields in schema order.
  return (
    Boolean(saved) &&
    JSON.stringify(reference.parse(saved)) ===
      JSON.stringify(reference.parse(current))
  );
}
