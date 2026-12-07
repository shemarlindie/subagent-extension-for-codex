import { childLifecycleTool } from "../../../../core/shared/events/child-agent.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import { titleCase } from "../../../../core/shared/text.ts";
import type { NativeItem } from "../runtime/native-history.ts";

export function childName(path: unknown) {
  const key = typeof path === "string" && path.split("/").at(-1);

  return key ? titleCase(key) : undefined;
}

export function childActivityTool(
  item: NativeItem,
  titles: ReadonlyMap<string, string>,
): EventPayloadMap["tool.started"] | undefined {
  const kind = item.kind;
  const name = childName(item.agentPath);

  if (
    (kind !== "started" && kind !== "completed" && kind !== "interrupted") ||
    typeof item.agentThreadId !== "string"
  ) {
    return undefined;
  }

  const started = item.kind === "started";
  const title = started && titles.get(item.agentThreadId)?.trim();

  return childLifecycleTool(
    item.id,
    { thread_id: item.agentThreadId, kind, name },
    {
      ...(title && { title }),
      ...(started && { model: item.model, effort: item.reasoningEffort }),
    },
  );
}
