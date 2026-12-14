import type { RenderElement } from "claude-code";

import { planProgress } from "../../../../../core/shared/tasks/plan.ts";
import {
  responseOutcome,
  type TimelineItem,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { SKIPPED_ANSWER } from "../../../../../panel/features/tasks/controls/question-answers.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import {
  NEW_MESSAGES_ID,
  newMessagesIndex,
} from "../../../../../panel/features/tasks/unread/new-messages.ts";
import { formatUserDateTime } from "../../../../../panel/shared/utils/user-date-time.ts";
import { Action } from "../../ui/action.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Divider } from "../../ui/divider.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { isTerminal, view } from "../../ui/view.ts";
import { inspect } from "../inspector/preview.ts";
import { canAnswer, type ChatTimeline } from "./chat-timeline.ts";
import { ChildCard } from "./child-agents.tsx";
import { Message, SentBubble } from "./message.tsx";
import { Outcome } from "./outcome.tsx";
import { PlanSteps } from "./plan.tsx";

/** How many rows one drawing shows before the reader asks for more. */
const SHOWN_ROWS = 40;

type RowProps = {
  task: Task;
  items: TimelineItem[];
  index: number;
  writing?: string;
  answerableTurn?: number;
};

/** Rows that sit closer together when consecutive. */
function rowGroup(item: TimelineItem | undefined) {
  if (item?.kind === "child" || item?.kind === "child-start") return "children";

  // Keep the terminal's blank line below each always-visible timestamp.
  if (
    item?.kind === "message" &&
    item.message.from === "user" &&
    !isTerminal()
  ) {
    return "user";
  }

  return undefined;
}

/** One row of Chat. An outcome shows with the reply before it. */
function drawRow({
  task,
  items,
  index,
  writing,
  answerableTurn,
}: RowProps): RenderElement | null {
  const { state } = view();
  const item = items[index];
  if (!item) return null;

  switch (item.kind) {
    case "message": {
      const outcome = responseOutcome(item, items[index + 1]);

      return (
        <Message
          task={task}
          message={item.message}
          streaming={item.id === writing}
          {...(outcome ? { outcome } : {})}
          answerable={
            Boolean(item.message.wrap_up) &&
            item.message.turn === answerableTurn
          }
        />
      );
    }

    case "outcome":
      return responseOutcome(items[index - 1], item) ? null : (
        <Outcome outcome={item} />
      );
    case "answers":
      return (
        <SentBubble parent={item.from === "parent"}>
          {item.answers.map(({ question, answer }) => (
            <Box flexDirection="column">
              <Help>{question}</Help>
              <Text dimColor={answer === SKIPPED_ANSWER}>
                {answer === SKIPPED_ANSWER ? "Skipped" : answer}
              </Text>
            </Box>
          ))}
        </SentBubble>
      );

    case "plan": {
      const { done, total } = planProgress(item.steps);

      return (
        <Disclosure
          id={`plan:${item.id}`}
          title="Plan"
          detail={`${done} of ${total}`}
          content={() => <PlanSteps steps={item.steps} />}
        />
      );
    }

    case "visual":
      return (
        <NavRow
          id={item.id}
          icon="preview"
          label={item.title}
          detail="Visual"
          onPress={() => inspect(item)}
        />
      );
    case "child":
      return <ChildCard child={item} />;
    case "child-start":
      return (
        <Box paddingX="xs" columnGap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Marked mark={<Icon name="agent" size={14} dim />}>
              <Text size="footnote" wrap="truncate-end">
                <Text weight="medium">{item.name}</Text>
                <Text dimColor>{" started"}</Text>
              </Text>
            </Marked>
          </Box>
          <Box flexShrink={0}>
            <Help>
              {formatUserDateTime(item.timestamp, state.host, {
                day: undefined,
                month: undefined,
                year: undefined,
                timeZoneName: undefined,
              })}
            </Help>
          </Box>
        </Box>
      );
    case "note":
      return item.note === "failure" ? (
        <Failure>{item.text}</Failure>
      ) : (
        <Divider label={item.text} />
      );
  }
}

const shownKey = (task: Task) => `chat-rows:${task.id}`;

type EarlierProps = {
  task: Task;
  chat: ChatTimeline["chat"];
  /** Whether read messages are left out of the drawing. */
  hidden: boolean;
};

/** Draws more of the messages read so far, or reads older ones. */
function Earlier({ task, chat, hidden }: EarlierProps) {
  const { controller, local } = view();
  if (!hidden && !chat.older) return null;
  const key = shownKey(task);

  return (
    <Action
      id="chat-earlier"
      label={chat.loadingOlder ? "Loading…" : "Show earlier messages"}
      quiet
      disabled={!hidden && chat.loadingOlder}
      onPress={async () => {
        local.set(key, local.get(key, SHOWN_ROWS) + SHOWN_ROWS);
        if (!hidden) await controller.taskDetails.loadOlderChat();
      }}
    />
  );
}

type TimelineProps = {
  task: Task;
  timeline: ChatTimeline | undefined;
  turns: (number | undefined)[];
  turn: number | undefined;
};

/** The complete conversation or the loaded messages from one turn. */
export function Timeline({ task, timeline, turns, turn }: TimelineProps) {
  const { controller, local, reader } = view();
  if (!timeline) return <Loading label="Loading messages…" />;
  const { chat } = timeline;

  const writing =
    (turn ?? task.turn) === task.turn ? timeline.writing : undefined;

  const history =
    turn === undefined
      ? timeline.items
      : timeline.items.filter((_, index) => turns[index] === turn);

  const items = writing ? [...history, writing] : history;

  const { newFrom } = reader;

  const divider =
    turn !== undefined || newFrom === undefined
      ? undefined
      : newMessagesIndex(items, newFrom);

  const shown = local.get(shownKey(task), SHOWN_ROWS);

  const first = Math.min(
    Math.max(0, items.length - shown),
    divider ?? Infinity,
  );

  // Give controls the drawing's text budget before spending it on history.

  const earlier = (turn === undefined || turn === turns[0] || first > 0) && (
    <Earlier task={task} chat={chat} hidden={first > 0} />
  );

  const newer = chat.newer && (turn === undefined || turns.at(-1) === turn) && (
    <Action
      id="chat-newer"
      label={chat.loadingNewer ? "Loading…" : "Load newer messages"}
      quiet
      disabled={chat.loadingNewer}
      onPress={() => controller.taskDetails.loadNewerChat()}
    />
  );

  const rows = drawRows(
    task,
    items,
    divider,
    first,
    writing?.id,
    canAnswer(task) ? task.turn : undefined,
  );

  return (
    <Box flexDirection="column" gap="md">
      {earlier}

      {rows.length ? rows : <Empty>No messages yet.</Empty>}
      {newer}
    </Box>
  );
}

/** Group adjacent rows while keeping the unread boundary visible. */
function drawRows(
  task: Task,
  items: TimelineItem[],
  divider: number | undefined,
  first: number,
  writing?: string,
  answerableTurn?: number,
) {
  const rows: RenderElement[] = [];
  let group: ReturnType<typeof rowGroup>;
  let grouped: RenderElement[] = [];

  const stackRows = () => {
    if (!grouped.length) return;

    rows.unshift(
      <Box flexDirection="column" gap={group === "children" ? "xs" : 0}>
        {grouped}
      </Box>,
    );

    grouped = [];
  };

  // A full drawing cuts its last text, so draw the newest rows first.
  for (let index = items.length - 1; index >= first; index--) {
    const row = drawRow({
      task,
      items,
      index,
      writing,
      answerableTurn,
    });

    const nextGroup = rowGroup(items[index]);
    if (nextGroup !== group) stackRows();
    group = nextGroup;
    if (row) (group ? grouped : rows).unshift(row);

    if (index === divider) {
      stackRows();

      rows.unshift(
        <Box key={NEW_MESSAGES_ID}>
          <Box flexDirection="column" flexGrow={1}>
            <Divider label="New" color="suggestion" />
          </Box>
        </Box>,
      );
    }
  }

  stackRows();

  return rows;
}
