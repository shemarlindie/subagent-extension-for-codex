import { titleCase } from "../../../../core/shared/text.ts";
import type { NativeItem } from "../runtime/native-history.ts";

export function childName(path: unknown) {
  const key = typeof path === "string" && path.split("/").at(-1);

  return key ? titleCase(key) : undefined;
}

export function childActivityTool(
  item: NativeItem,
  titles: ReadonlyMap<string, string>,
) {
  if (item.kind !== "started" && item.kind !== "completed") return undefined;
  const name = childName(item.agentPath);
  if (!name || typeof item.agentThreadId !== "string") return undefined;
  const started = item.kind === "started";
  const title = started && titles.get(item.agentThreadId)?.trim();

  return {
    id: item.id,
    name: started
      ? [`Started ${name}`, title].filter(Boolean).join(" · ")
      : `Finished ${name}`,
    input: {
      thread_id: item.agentThreadId,
      ...(started && { model: item.model, effort: item.reasoningEffort }),
    },
  };
}
