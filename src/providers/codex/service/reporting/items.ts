import { parsePatch, structuredPatch, type StructuredPatchHunk } from "diff";
import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import { patchFile } from "../runtime/file-approvals.ts";
import type { NativeItem } from "../runtime/native-history.ts";

const change = patchFile.extend({ diff: z.string().optional() });

function recordPatch(
  ctx: Pick<RunContext, "editUnrecorded" | "fileChanged">,
  { path, kind, diff }: z.infer<typeof change>,
) {
  if (kind.type === "update" && kind.move_path) {
    // The move supplies neither the whole original nor the whole new file.
    ctx.editUnrecorded(path, "tool");
    ctx.editUnrecorded(kind.move_path, "tool");

    return;
  }

  if (diff === undefined) {
    ctx.editUnrecorded(path, "tool");

    return;
  }

  if (kind.type !== "update") {
    const created = kind.type === "add";

    const { hunks } = structuredPatch(
      path,
      path,
      created ? "" : diff,
      created ? diff : "",
    );

    if (hunks.length) {
      ctx.fileChanged({
        path,
        hunks,
        source: "tool",
        ...(created ? { created: true } : { deleted: true }),
      });
    } else {
      ctx.editUnrecorded(path, "tool");
    }

    return;
  }

  let hunks: StructuredPatchHunk[] | undefined;

  try {
    hunks = parsePatch(diff).at(0)?.hunks;
  } catch {
    // A malformed native hunk still identifies the affected path.
  }

  if (hunks?.length) ctx.fileChanged({ path, hunks, source: "tool" });
  else ctx.editUnrecorded(path, "tool");
}

const knownRead = z
  .array(z.object({ type: z.enum(["read", "listFiles", "search"]) }))
  .nonempty();

export function nativeTool(item: NativeItem) {
  const id = item.id;

  switch (item.type) {
    case "subAgentActivity":
      if (item.kind !== "started") return undefined;

      return {
        id,
        name: "Spawn child agent",
        input: {
          thread_id: item.agentThreadId,
          model: item.model,
          effort: item.reasoningEffort,
        },
      };
    case "commandExecution":
      return { id, name: "Shell", input: { command: item.command } };

    case "fileChange": {
      const paths = z
        .array(patchFile)
        .safeParse(item.changes)
        .data?.map((file) => file.path);

      return { id, name: "Apply patch", input: { path: paths?.[0], paths } };
    }

    case "mcpToolCall":
      return {
        id,
        name: typeof item.tool === "string" ? item.tool : "MCP tool",
      };
    default:
      return undefined;
  }
}

export function recordNativeItem(
  ctx: Pick<RunContext, "emit" | "editUnrecorded" | "fileChanged">,
  item: NativeItem,
  fullEvents: boolean,
  origin?: ChildAgentOrigin,
) {
  const source = origin && { agent_origin: origin };

  if (
    item.type === "agentMessage" &&
    (origin || item.phase !== "final_answer") &&
    item.text
  ) {
    ctx.emit("agent.message", {
      ...source,
      role: "assistant",
      phase: "commentary",
      message_id: item.id,
      text: item.text,
    });
  } else if (item.type === "subAgentActivity" && item.kind === "started") {
    const tool = nativeTool(item);
    if (tool) ctx.emit("tool.completed", { ...tool, ...source });
  } else if (item.type === "fileChange") {
    recordFileChange(ctx, item, fullEvents, origin);
  } else if (item.type === "commandExecution") {
    const readOnly = knownRead.safeParse(item.commandActions).success;

    // An unclassified shell command can change files even when it exits unsuccessfully.
    if (item.status !== "declined" && !readOnly) {
      ctx.editUnrecorded(undefined, "command");
    }

    ctx.emit("tool.completed", {
      ...source,
      id: item.id,
      name: "Shell",
      error: item.status !== "completed",
      input: { command: item.command },
      ...((fullEvents || !readOnly) &&
        typeof item.aggregatedOutput === "string" && {
          content: item.aggregatedOutput,
        }),
    });
  } else if (item.type === "mcpToolCall") {
    ctx.emit("tool.completed", {
      ...source,
      id: item.id,
      name: typeof item.tool === "string" ? item.tool : "MCP tool",
      error: item.status !== "completed",
    });
  }
}

function recordFileChange(
  ctx: Pick<RunContext, "emit" | "editUnrecorded" | "fileChanged">,
  item: NativeItem,
  fullEvents: boolean,
  origin?: ChildAgentOrigin,
) {
  const changes = z.array(change).safeParse(item.changes);

  for (const file of changes.data ?? []) {
    try {
      if (item.status === "completed") {
        recordPatch(ctx, file);
      } else if (item.status === "failed") {
        ctx.editUnrecorded(file.path, "tool");

        if (file.kind.type === "update" && file.kind.move_path) {
          ctx.editUnrecorded(file.kind.move_path, "tool");
        }
      }
    } catch (error) {
      // Resolving a changed path can fail after the worker has already edited it.
      if (!(error instanceof Error && "syscall" in error)) throw error;

      logError("provider.file_edit_record_failed", error, {
        tool: "Apply patch",
      });
    }
  }

  ctx.emit("tool.completed", {
    ...(origin && { agent_origin: origin }),
    id: item.id,
    name: "Apply patch",
    error: item.status !== "completed",
    input: {
      paths: changes.data?.map((file) => file.path) ?? [],
      ...(fullEvents && { changes: item.changes }),
    },
  });
}
