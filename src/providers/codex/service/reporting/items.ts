import { parsePatch, structuredPatch, type StructuredPatchHunk } from "diff";
import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import {
  EVENT_EXCERPT_CHARS,
  replyExcerpt,
} from "../../../../core/shared/tasks/conversation/reply.ts";
import { patchFile } from "../runtime/file-approvals.ts";
import { nativeTime, type NativeItem } from "../runtime/native-history.ts";
import { childActivityTool } from "./child-activity.ts";
import { webSearchPreview } from "./web-search.ts";

const change = patchFile.extend({ diff: z.string().optional() });
const reportedChange = change.or(patchFile.pick({ path: true }));

/** Keep each named patch entry, even when only its path is understood. */
function patchEntries(changes: unknown) {
  if (!Array.isArray(changes)) return [];

  return changes.flatMap((entry: unknown) => {
    const parsed = reportedChange.safeParse(entry);

    return parsed.success ? [parsed.data] : [];
  });
}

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

export function nativeTool(
  item: NativeItem,
  titles: ReadonlyMap<string, string>,
) {
  const id = item.id;

  switch (item.type) {
    case "subAgentActivity":
      return childActivityTool(item, titles);

    case "webSearch":
      return { id, name: "Web search" };

    case "commandExecution":
      return { id, name: "Shell", input: { command: item.command } };

    case "fileChange": {
      const paths = patchEntries(item.changes).map((file) => file.path);

      return { id, name: "Apply patch", input: { path: paths[0], paths } };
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

export function completeNativeTool(
  ctx: Pick<RunContext, "emit">,
  item: NativeItem,
  tool: EventPayloadMap["tool.completed"],
  origin?: ChildAgentOrigin,
) {
  ctx.emit(
    "tool.completed",
    {
      ...tool,
      ...(origin && { agent_origin: origin }),
      ...(item.startedAtMs != null && {
        started_at: nativeTime(item.startedAtMs),
      }),
    },
    nativeTime(item.completedAtMs),
  );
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
    ctx.emit(
      "agent.message",
      {
        ...source,
        role: "assistant",
        phase: item.phase === "final_answer" ? "final_answer" : "commentary",
        message_id: item.id,
        text: item.text,
      },
      nativeTime(item.startedAtMs ?? item.completedAtMs),
    );
  } else if (item.type === "reasoning") {
    // Only summary holds text the worker intended to show.
    const parts = z.array(z.string()).safeParse(item.summary).data;

    const summary = parts
      ?.map((part) => part.trim())
      .filter(Boolean)
      .join("\n\n");

    if (summary) {
      completeNativeTool(
        ctx,
        item,
        {
          id: item.id,
          name: "Reasoning summary",
          preview: "markdown",
          content: replyExcerpt(summary),
        },
        origin,
      );
    }
  } else if (item.type === "webSearch") {
    completeNativeTool(
      ctx,
      item,
      {
        id: item.id,
        name: "Web search",
        ...webSearchPreview(item),
      },
      origin,
    );
  } else if (item.type === "fileChange") {
    recordFileChange(ctx, item, fullEvents, origin);
  } else if (item.type === "commandExecution") {
    recordCommand(ctx, item, fullEvents, origin);
  } else if (item.type === "mcpToolCall") {
    completeNativeTool(
      ctx,
      item,
      {
        id: item.id,
        name: typeof item.tool === "string" ? item.tool : "MCP tool",
        error: item.status !== "completed",
      },
      origin,
    );
  }
}

/** Keep read output in full-event diagnostics and show the last lines of other commands. */
function commandOutput(
  output: unknown,
  readOnly: boolean,
  fullEvents: boolean,
) {
  if (typeof output !== "string") return {};
  if (readOnly) return fullEvents ? { content: output } : {};

  const content =
    output.length > EVENT_EXCERPT_CHARS
      ? "… (truncated)\n" +
        output.slice(-EVENT_EXCERPT_CHARS).replace(/^[\uDC00-\uDFFF]/, "")
      : output;

  return { content, ...(content.trim() && { preview: "tail" as const }) };
}

function recordCommand(
  ctx: Pick<RunContext, "emit" | "editUnrecorded">,
  item: NativeItem,
  fullEvents: boolean,
  origin?: ChildAgentOrigin,
) {
  const readOnly = knownRead.safeParse(item.commandActions).success;

  // An unclassified shell command can change files even when it exits unsuccessfully.
  if (item.status !== "declined" && !readOnly) {
    ctx.editUnrecorded(undefined, "command");
  }

  completeNativeTool(
    ctx,
    item,
    {
      id: item.id,
      name: "Shell",
      error: item.status !== "completed",
      input: { command: item.command },
      ...commandOutput(item.aggregatedOutput, readOnly, fullEvents),
    },
    origin,
  );
}

function recordFileChange(
  ctx: Pick<RunContext, "emit" | "editUnrecorded" | "fileChanged">,
  item: NativeItem,
  fullEvents: boolean,
  origin?: ChildAgentOrigin,
) {
  const changes = patchEntries(item.changes);

  for (const file of changes) {
    try {
      if (item.status === "completed") {
        if ("kind" in file) recordPatch(ctx, file);
        else ctx.editUnrecorded(file.path, "tool");
      } else if (item.status === "failed") {
        ctx.editUnrecorded(file.path, "tool");

        if (
          "kind" in file &&
          file.kind.type === "update" &&
          file.kind.move_path
        ) {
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

  completeNativeTool(
    ctx,
    item,
    {
      id: item.id,
      name: "Apply patch",
      error: item.status !== "completed",
      input: {
        paths: changes.map((file) => file.path),
        ...(fullEvents && { changes: item.changes }),
      },
    },
    origin,
  );
}
