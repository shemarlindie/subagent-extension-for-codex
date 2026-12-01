import { titleCase } from "../../../../core/shared/text.ts";
import type { NativeItem } from "../runtime/native-history.ts";

export function childName(path: unknown) {
  const key = typeof path === "string" && path.split("/").at(-1);

  return key ? titleCase(key) : undefined;
}

function lifecycleVerb(kind: unknown) {
  switch (kind) {
    case "started":
      return "Started";
    case "completed":
      return "Finished";
    case "interrupted":
      return "Interrupted";
    default:
      return undefined;
  }
}

export function childActivityTool(
  item: NativeItem,
  titles: ReadonlyMap<string, string>,
) {
  const verb = lifecycleVerb(item.kind);
  const name = childName(item.agentPath);

  if (!verb || !name || typeof item.agentThreadId !== "string") {
    return undefined;
  }

  const started = item.kind === "started";
  const title = started && titles.get(item.agentThreadId)?.trim();

  return {
    id: item.id,
    child_lifecycle: true,
    name: `${verb} ${name}`,
    input: {
      thread_id: item.agentThreadId,
      ...(title && { title }),
      ...(started && { model: item.model, effort: item.reasoningEffort }),
    },
  };
}
