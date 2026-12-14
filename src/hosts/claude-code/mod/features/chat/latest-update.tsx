import { rowStatus } from "../../../../../core/shared/tasks/task-status.ts";
import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { showLatestReply } from "../inspector/navigation.ts";
import { canAnswer, type ChatTimeline } from "./chat-timeline.ts";
import { WrapUp } from "./message.tsx";

type UpdateProps = {
  task: Task;
  timeline: ChatTimeline | undefined;
  short: boolean;
};

/** Prefer the worker's current words over older activity or the task prompt. */
function latest(task: Task, timeline: ChatTimeline) {
  const { writing, items, chat } = timeline;

  const latest = items.findLast(
    (item) => item.kind === "message" && item.message.from === "worker",
  );

  const message =
    writing?.message ??
    (!chat.newer && latest?.kind === "message" ? latest.message : undefined);

  const current = message?.turn === task.turn ? message : undefined;
  const reply = task.reply?.turn === task.turn ? task.reply : undefined;

  const text =
    current?.text ||
    reply?.text ||
    task.live_activity?.text ||
    task.description;

  let label = "Task";
  if (task.live_activity) label = "Activity";
  if (current || reply) label = "Latest update";

  return { current, label, text };
}

/** A bounded plain-text excerpt. The conversation keeps full Markdown and files. */
export function LatestUpdate({ task, timeline, short }: UpdateProps) {
  const { state } = view();
  if (!timeline) return <Loading label="Loading messages…" />;
  const { current, label, text } = latest(task, timeline);
  const status = rowStatus(task);
  const limit = short ? 90 : 230;

  const plain = citationParts(text)
    .map((part) =>
      typeof part === "string"
        ? part.replace(/!?\[([^\]\n]+)\]\([^()\s]+\)/g, "$1")
        : part.path,
    )
    .join("");

  const excerpt = clip(
    plain,
    task.pending_input ? Math.min(140, limit) : limit,
  );

  const more =
    excerpt.endsWith("…") ||
    Boolean(current?.attachments?.length) ||
    timeline.chat.newer;

  const timestamp = current?.timestamp;

  return (
    <Box flexDirection="column" gap="xs">
      {task.error && <Failure>{clip(task.error, limit)}</Failure>}
      {(!short || status.kind !== "running") && (
        <Box alignItems="center" justifyContent="space-between">
          <Help>{short ? status.label : label}</Help>
          {timestamp && (
            <Help>{formatOutcomeTimestamp(timestamp, state.host)}</Help>
          )}
        </Box>
      )}
      <Text>{excerpt}</Text>
      {current?.wrap_up && (
        <WrapUp task={task} message={current} answerable={canAnswer(task)} />
      )}
      {more && (
        <Box justifyContent="flex-end">
          <Action
            id="full-reply"
            label="Continue reading"
            quiet
            onPress={showLatestReply}
          />
        </Box>
      )}
    </Box>
  );
}
