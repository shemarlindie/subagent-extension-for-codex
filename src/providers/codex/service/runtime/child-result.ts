import { z } from "zod";

import type { Task } from "../../../../core/shared/tasks/model.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { listTurns, turnItems } from "./native-history.ts";
import { readSessionRoot } from "./session-root.ts";
import { descendants } from "./session-tree.ts";

const query = z.strictObject({
  thread_id: z.uuid().optional(),
  turn_id: z.uuid().optional(),
});

export const childResultTool = {
  type: "function",
  name: "subx_child_result",
  description:
    "Look up your own child's saved final answer, including after resuming. With no arguments, list your child thread IDs. Supply a thread_id for its latest turn or also supply a turn_id for a particular result. Reading never starts a turn.",
  inputSchema: z.toJSONSchema(query),
};

/** Reads a final answer only after verifying the task root and native parent chain. */
export async function childResult(
  client: Pick<AppServerClient, "request">,
  task: Task,
  home: string,
  input: unknown,
) {
  const args = query.parse(input);
  const { thread: root } = await readSessionRoot(client, task, home);
  const children = await descendants(client, home, root.id);

  const response = (text: string, success = true) => ({
    success,
    contentItems: [{ type: "inputText", text }],
  });

  if (!args.thread_id && !args.turn_id) {
    return response(
      JSON.stringify(
        children.map(({ id, parent }) => ({
          thread_id: id,
          parent_thread_id: parent,
        })),
      ),
    );
  }

  const child = children.find(({ id }) => id === args.thread_id);
  if (!child) return response("Unknown child for this task.", false);
  const turns = await listTurns(client, child.id);

  const turn = args.turn_id
    ? turns.find(({ id }) => id === args.turn_id)
    : turns[0];

  if (!turn || turn.status !== "completed") {
    return response(
      turn ? "Child turn is " + turn.status + "." : "Child turn unavailable.",
      false,
    );
  }

  const items = await turnItems(client, child.id, turn.id);

  return response(
    items
      .filter(
        (item) => item.type === "agentMessage" && item.phase === "final_answer",
      )
      .map((item) => item.text)
      .join("\n\n"),
  );
}
