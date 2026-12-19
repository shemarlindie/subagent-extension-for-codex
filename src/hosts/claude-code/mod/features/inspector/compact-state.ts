import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import { busyStatuses } from "../../../../../core/shared/tasks/model.ts";
import type { TimelineItem } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";

/**
 * Where the latest `/compact` stands in a task's Chat: waiting for its turn,
 * running, or finished with the compaction note. Undefined when the latest
 * message from the user or Claude Code is something else, since that adds
 * context to compact.
 */
export function compactState(
  { status, turn }: Pick<Task, "status" | "turn">,
  items: TimelineItem[],
) {
  const index = items.findLastIndex(
    (item) => item.kind === "message" && item.message.from !== "worker",
  );

  const request = items[index];

  if (
    request?.kind !== "message" ||
    request.message.kind !== "message" ||
    slashCommand(request.message.text) !== "compact"
  ) {
    return undefined;
  }

  // Waiting commands stay out of Chat, so once it shows, the task's next or
  // current turn runs it.
  if (status !== "running" && busyStatuses.includes(status)) {
    return { label: "Queued" };
  }

  // Its turn is the task's current one, after any turn it waited for.
  const after = items.slice(index + 1);

  const own = after.slice(
    after.findLastIndex((item) => item.kind === "outcome" && item.turn < turn) +
      1,
  );

  const outcome = own.find((item) => item.kind === "outcome");

  if (outcome?.kind !== "outcome") {
    return status === "running" ? { label: "Compacting…" } : undefined;
  }

  const note = own.find(
    (item) => item.kind === "note" && item.note === "compaction",
  );

  return note?.kind === "note" && outcome.outcome === "completed"
    ? { label: "Compacted", text: note.text }
    : undefined;
}
