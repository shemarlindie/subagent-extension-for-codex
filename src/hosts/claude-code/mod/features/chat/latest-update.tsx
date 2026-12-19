import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { clip } from "../../ui/text.ts";
import { showLatestReply } from "../inspector/navigation.ts";
import {
  chatTimeline,
  messageTime,
  type ChatTimeline,
} from "./chat-timeline.ts";

/** The longest excerpt, and a shorter one above a pending request. */
const EXCERPT = 230;
const PENDING_EXCERPT = 140;

/** Ignore older turns and pages that don't include the latest reply. */
function currentMessage({ writing, items, chat }: ChatTimeline, turn: number) {
  if (chat.newer) return undefined;
  if (writing) return writing.message;

  const latest = items.findLast(
    (item) =>
      item.kind === "message" &&
      item.message.from === "worker" &&
      item.message.turn === turn,
  );

  return latest?.kind === "message" ? latest.message : undefined;
}

/** Prefer the worker's recap over the full reply on the desk. */
function latest(task: Task, timeline: ChatTimeline) {
  const current = currentMessage(timeline, task.turn);
  const reply = task.reply?.turn === task.turn ? task.reply : undefined;

  const wrapUp = current?.wrap_up ?? reply;

  const text =
    wrapUp?.recap ||
    current?.text ||
    reply?.text ||
    task.live_activity?.text ||
    task.description;

  let label = "Task";
  if (task.live_activity) label = "Activity";
  if (current || reply) label = "Latest update";

  const more = timeline.chat.newer || Boolean(current?.attachments?.length);

  return { label, text, wrapUp, more, timestamp: current?.timestamp };
}

/** A bounded plain-text excerpt. The conversation keeps full Markdown and files. */
export function LatestUpdate({ task }: { task: Task }) {
  const timeline = chatTimeline(task);
  if (!timeline) return <Loading label="Loading messages…" />;

  const { label, text, wrapUp, more, timestamp } = latest(task, timeline);
  const ask = wrapUp?.ask;

  const plain = citationParts(text)
    .map((part) =>
      typeof part === "string"
        ? part.replace(/!?\[([^\]\n]+)\]\([^()\s]+\)/g, "$1")
        : part.path,
    )
    .join("");

  const excerpt = clip(plain, task.pending_input ? PENDING_EXCERPT : EXCERPT);

  return (
    <Box flexDirection="column" gap="xs">
      {/* The text lines up with the rows. A card keeps the full width. */}
      <Box flexDirection="column" gap="xs" paddingX={rowInset()}>
        {task.error && <Failure>{clip(task.error, EXCERPT)}</Failure>}
        <Box alignItems="center" justifyContent="space-between">
          <Help>{label}</Help>
          {timestamp && <Help>{messageTime(timestamp)}</Help>}
        </Box>
        <Text>{excerpt}</Text>
        {(more || excerpt.endsWith("…")) && (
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
      {ask && (
        // Claude Code reads the question with the reply and answers it.
        <Card appearance="filled">
          <Text weight="semibold">{ask}</Text>
          <Help>Claude Code answers this from chat.</Help>
        </Card>
      )}
    </Box>
  );
}
