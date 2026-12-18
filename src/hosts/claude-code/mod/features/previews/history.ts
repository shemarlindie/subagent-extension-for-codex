import * as z from "zod";

const startResult = z.object({
  result: z.object({ id: z.string(), conversation_id: z.string() }),
});

/** The proxy sends structured content. Claude Code also stores it as JSON text. */
export function startedTask(output: unknown, session: string) {
  let data = output;

  if (typeof data === "string") {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      return;
    }
  }

  if (data && typeof data === "object" && "structuredContent" in data) {
    data = data.structuredContent;
  }

  const task = startResult.safeParse(data).data?.result;

  return task?.conversation_id === session ? task.id : undefined;
}
