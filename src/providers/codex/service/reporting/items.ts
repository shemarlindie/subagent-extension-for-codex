import { parsePatch, structuredPatch, type StructuredPatchHunk } from "diff";
import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import {
  EVENT_EXCERPT_CHARS,
  replyExcerpt,
} from "../../../../core/shared/tasks/conversation/reply.ts";
import { patchFile } from "../runtime/file-approvals.ts";
import { nativeTime, type NativeItem } from "../runtime/native-history.ts";
import { childActivityTool } from "./child-activity.ts";
import { imageGenerationFields } from "./image-generation.ts";
import { mcpResult, mcpTool } from "./mcp-tool.ts";
import { webActionFields } from "./web-search.ts";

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

  let hunks: StructuredPatchHunk[] | undefined;

  if (diff !== undefined && kind.type === "update") {
    try {
      hunks = parsePatch(diff)[0]?.hunks;
    } catch {
      // A malformed native hunk still identifies the affected path.
    }
  } else if (diff !== undefined) {
    const created = kind.type === "add";

    hunks = structuredPatch(
      path,
      path,
      created ? "" : diff,
      created ? diff : "",
    ).hunks;
  }

  if (hunks?.length) {
    ctx.fileChanged({
      path,
      hunks,
      source: "tool",
      ...(kind.type === "add" && { created: true }),
      ...(kind.type === "delete" && { deleted: true }),
    });
  } else {
    ctx.editUnrecorded(path, "tool");
  }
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

    case "imageView":
      if (typeof item.path !== "string") return undefined;

      return { id, name: "View image", input: { path: item.path } };

    case "imageGeneration":
      return { id, name: "Generate image" };

    case "webSearch":
      return { id, name: "Web search" };

    case "commandExecution":
      return { id, name: "Shell", input: { command: item.command } };

    case "fileChange": {
      const paths = patchEntries(item.changes).map((file) => file.path);

      return { id, name: "Apply patch", input: { path: paths[0], paths } };
    }

    case "mcpToolCall":
      return mcpTool(item);
    default:
      return undefined;
  }
}

function completeNativeTool(
  ctx: Pick<RunContext, "emit">,
  item: NativeItem,
  tool: EventPayloadMap["tool.completed"],
) {
  ctx.emit(
    "tool.completed",
    {
      ...tool,
      ...(item.startedAtMs != null && {
        started_at: nativeTime(item.startedAtMs),
      }),
    },
    nativeTime(item.completedAtMs),
  );
}

/**
 * The copy of an image the root worker viewed. Chat shows a child's views by
 * name in the child's card. Codex reports only views that succeeded.
 */
function imageViewFields(
  ctx: Pick<RunContext, "imageViewed">,
  item: NativeItem,
  child: boolean,
): Partial<EventPayloadMap["tool.completed"]> {
  if (child || typeof item.path !== "string") return {};
  const viewed_image = ctx.imageViewed(item.path);

  return viewed_image ? { viewed_image } : {};
}

/** Emit a native message or the terminal payload of its matching tool. */
export function recordNativeItem(
  ctx: Pick<
    RunContext,
    "emit" | "editUnrecorded" | "fileChanged" | "fileShown" | "imageViewed"
  >,
  item: NativeItem,
  fullEvents: boolean,
  tool: ReturnType<typeof nativeTool>,
  child = false,
) {
  if (
    item.type === "agentMessage" &&
    (child || item.phase !== "final_answer") &&
    item.text
  ) {
    ctx.emit(
      "agent.message",
      {
        role: "assistant",
        phase: item.phase === "final_answer" ? "final_answer" : "commentary",
        message_id: item.id,
        text: item.text,
      },
      nativeTime(item.startedAtMs ?? item.completedAtMs),
    );

    return;
  }

  if (item.type === "reasoning") {
    const summary = z
      .array(z.string())
      .safeParse(item.summary)
      .data?.map((part) => part.trim())
      .filter(Boolean)
      .join("\n\n");

    if (summary) {
      completeNativeTool(ctx, item, {
        id: item.id,
        name: "Reasoning summary",
        preview: "markdown",
        content: replyExcerpt(summary),
      });
    }

    return;
  }

  if (!tool) return;
  const payload: EventPayloadMap["tool.completed"] = { ...tool };

  switch (item.type) {
    case "webSearch":
      Object.assign(payload, webActionFields(item));
      break;
    case "imageGeneration":
      Object.assign(payload, imageGenerationFields(ctx, item));
      break;
    case "imageView":
      Object.assign(payload, imageViewFields(ctx, item, child));
      break;
    case "fileChange":
      payload.input = fileChanges(ctx, item, fullEvents);
      payload.error = item.status !== "completed";
      break;

    case "commandExecution": {
      const readOnly = knownRead.safeParse(item.commandActions).success;

      // An unclassified shell command can edit even when it exits unsuccessfully.
      if (item.status !== "declined" && !readOnly) {
        ctx.editUnrecorded(undefined, "command");
      }

      Object.assign(
        payload,
        commandOutput(item.aggregatedOutput, readOnly, fullEvents),
      );

      payload.error = item.status !== "completed";
      break;
    }

    case "mcpToolCall":
      Object.assign(payload, mcpResult(item));
      payload.error = item.status !== "completed";
      break;
  }

  completeNativeTool(ctx, item, payload);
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

function fileChanges(
  ctx: Pick<RunContext, "editUnrecorded" | "fileChanged">,
  item: NativeItem,
  fullEvents: boolean,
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

  return {
    paths: changes.map((file) => file.path),
    ...(fullEvents && { changes: item.changes }),
  };
}
