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

  if (!data || typeof data !== "object") return;
  if ("structuredContent" in data) data = data.structuredContent;
  if (!data || typeof data !== "object" || !("result" in data)) return;
  const task = data.result;

  if (
    task &&
    typeof task === "object" &&
    "id" in task &&
    typeof task.id === "string" &&
    "conversation_id" in task &&
    task.conversation_id === session
  ) {
    return task.id;
  }

  return undefined;
}
