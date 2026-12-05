import { structuredPatch, type StructuredPatchHunk as Hunk } from "diff";

import { hunksSchema } from "../../../../core/service/features/changes/hunks.ts";
import type {
  FileEdit,
  RunContext,
} from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";

interface FileEdits {
  edits: FileEdit[];
  unrecorded: (string | undefined)[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return undefined;
}

function path(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value : undefined;
}

function computedHunks(before: unknown, after: unknown): Hunk[] | undefined {
  if (typeof before !== "string" || typeof after !== "string") return;

  return structuredPatch("", "", before, after, undefined, undefined, {
    context: 3,
  }).hunks;
}

function add(
  result: FileEdits,
  filePath: string | undefined,
  hunks: Hunk[] | undefined,
  flags: Pick<FileEdit, "created" | "deleted" | "source">,
) {
  if (!filePath || !hunks) {
    result.unrecorded.push(filePath);
  } else if (hunks.length) {
    result.edits.push({ path: filePath, hunks, ...flags });
  }
}

function toolEdit(
  result: FileEdits,
  tool: "Write" | "Edit" | "NotebookEdit",
  response: Record<string, unknown>,
) {
  if (tool !== "NotebookEdit" && response.staged === true) return;

  if (tool === "NotebookEdit") {
    add(
      result,
      path(response.notebook_path),
      computedHunks(response.original_file, response.updated_file),
      { source: "tool" },
    );

    return;
  }

  const filePath = path(response.filePath);
  let hunks = hunksSchema.safeParse(response.structuredPatch).data;

  const created =
    tool === "Write"
      ? response.type === "create"
      : response.oldString === "" && response.originalFile === "";

  if (tool === "Write" && created) {
    hunks = computedHunks("", response.content);
  } else if (tool === "Write" && hunks?.length === 0) {
    hunks = computedHunks(response.originalFile, response.content);
  }

  add(result, filePath, hunks, {
    source: "tool",
    ...(created ? { created: true } : {}),
  });
}

function commandEdits(result: FileEdits, response: Record<string, unknown>) {
  const diff = record(response.bashEditDiff);
  if (!diff) return;

  if (diff.unavailable === true || diff.skipped === true) {
    result.unrecorded.push(undefined);

    return;
  }

  const changed: unknown[] = Array.isArray(diff.changedFiles)
    ? diff.changedFiles
    : [];

  const missing = new Set(changed.flatMap((value) => path(value) ?? []));

  for (const raw of Array.isArray(diff.files) ? diff.files : []) {
    const file = record(raw);
    const filePath = path(file?.filePath);
    if (filePath) missing.delete(filePath);

    add(result, filePath, hunksSchema.safeParse(file?.hunks).data, {
      source: "command",
      ...(file?.created === true && { created: true }),
      ...(file?.deleted === true && { deleted: true }),
    });
  }

  result.unrecorded.push(...missing);

  if (typeof diff.moreFiles === "number" && diff.moreFiles > missing.size) {
    result.unrecorded.push(undefined);
  }
}

/** Maps successful Claude tool responses without reading the workspace. */
export function claudeFileEdits(
  toolName: string,
  response: unknown,
): FileEdits {
  const result: FileEdits = { edits: [], unrecorded: [] };
  const value = record(response);
  if (!value || value.is_error || value.isError || value.error) return result;

  if (
    toolName === "Write" ||
    toolName === "Edit" ||
    toolName === "NotebookEdit"
  ) {
    toolEdit(result, toolName, value);
  } else if (toolName === "Bash") {
    commandEdits(result, value);
  }

  return result;
}

/** Recording failures must never block a tool that already ran successfully. */
export function recordClaudeFileEdits(
  context: Pick<RunContext, "fileChanged" | "editUnrecorded">,
  toolName: string,
  response: unknown,
  noGit = false,
): void {
  try {
    const result = claudeFileEdits(toolName, response);

    // Claude Code reports command edits only inside a Git work tree, so a
    // missing diff here can't show that the command edited nothing.
    if (noGit && toolName === "Bash" && !record(response)?.bashEditDiff) {
      context.editUnrecorded(undefined, "command");
    }

    for (const edit of result.edits) context.fileChanged(edit);

    for (const filePath of result.unrecorded) {
      context.editUnrecorded(
        filePath,
        toolName === "Bash" ? "command" : "tool",
      );
    }
  } catch (error) {
    logError("provider.edit_capture_failed", error, { tool: toolName });
  }
}
