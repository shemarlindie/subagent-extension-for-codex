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
import { HistoryLinks, rowPage } from "../../ui/history-links.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { completeForm, isTerminal, view } from "../../ui/view.ts";
import { showLatestReply } from "../inspector/navigation.ts";
import { inspect } from "../inspector/preview.ts";
import { canAnswer, type ChatTimeline } from "./chat-timeline.ts";
import { ChildCard } from "./child-agents.tsx";
import { Message, SentBubble } from "./message.tsx";
import { Outcome } from "./outcome.tsx";
import { PlanSteps } from "./plan.tsx";

type HistoryRows = {
  task: Task;
  items: TimelineItem[];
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
function drawRow(
  { task, items, writing, answerableTurn }: HistoryRows,
  index: number,
): RenderElement | null {
  const { state } = view();
  const item = items[index];
  if (!item) return null;

  switch (item.kind) {
    case "message":
      return (
        <Message
          task={task}
          message={item.message}
          streaming={item.id === writing}
          outcome={responseOutcome(item, items[index + 1])}
          answerable={
            Boolean(item.message.wrap_up) &&
            item.message.turn === answerableTurn
          }
        />
      );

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
            <Marked mark={<Icon name="agent" dim />}>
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

type TimelineProps = {
  task: Task;
  timeline: ChatTimeline | undefined;
  turns: (number | undefined)[];
  turn: number | undefined;
};

/** Keep outcomes with their replies when crossing a page boundary. */
function messageGroups(items: TimelineItem[]) {
  const groups: { id: string; items: TimelineItem[] }[] = [];

  for (const item of items) {
    const prior = groups.at(-1);
    if (prior && responseOutcome(prior.items[0], item)) prior.items.push(item);
    else groups.push({ id: item.id, items: [item] });
  }

  return groups;
}

const PAGE_SIZE = 12;

function historyPage({
  timeline,
  turns,
  turn,
}: TimelineProps & { timeline: ChatTimeline }) {
  const { controller, local } = view();
  const { chat } = timeline;
  const all = turn === undefined;

  const history = all
    ? timeline.items
    : timeline.items.filter((_, i) => turns[i] === turn);

  const groups = messageGroups(history);
  const name = `messages:${turn ?? "all"}`;
  const key = `preview:${name}`;
  const pending = `${key}:load`;
  const loading = chat.loadingOlder || chat.loadingNewer;
  const move = local.get<{ edge: string; older: boolean }>(pending);

  // A refresh can join a read in progress. Move only once the requested rows arrive.
  if (move && !loading) {
    local.forget(pending);
    const index = groups.findIndex((group) => group.id === move.edge);

    const end = move.older
      ? index - 1
      : Math.min(index + PAGE_SIZE, groups.length - 1);

    if (index >= 0 && groups[end]) local.hold(key, groups[end].id);
  }

  const page = rowPage(name, groups, (group) => group.id, PAGE_SIZE);

  const load = (direction: "older" | "newer") => {
    const older = direction === "older";
    const edge = groups.at(older ? 0 : -1);
    if (!edge) return;

    local.navigate(pending, { edge: edge.id, older });

    return older
      ? controller.taskDetails.loadOlderChat()
      : controller.taskDetails.loadNewerChat();
  };

  const atEnd = !page.latest && !chat.newer;

  const links = loading
    ? undefined
    : {
        earlier:
          page.earlier ??
          (chat.older && (all || turn === turns[0])
            ? () => load("older")
            : undefined),
        later:
          page.later ??
          (all && chat.newer
            ? (page.latest ?? (() => load("newer")))
            : undefined),
        latest: chat.newer ? showLatestReply : page.latest,
      };

  return { items: page.rows.flatMap((group) => group.items), atEnd, links };
}

/** The complete conversation or the loaded messages from one turn. */
export function Timeline(props: TimelineProps) {
  const { task, timeline, turn } = props;
  const { controller, state } = view();

  if (!timeline || timeline.chat.loadingLatest) {
    return <Loading label="Loading messages…" />;
  }

  const { chat } = timeline;
  const { items, atEnd, links } = historyPage({ ...props, timeline });
  const all = turn === undefined;

  const writing =
    atEnd && (turn ?? task.turn) === task.turn ? timeline.writing : undefined;

  if (writing) items.push(writing);

  const divider =
    all && task.unread
      ? newMessagesIndex(items, task.read_through ?? 0)
      : undefined;

  const controls = links ? (
    <HistoryLinks page={links} />
  ) : (
    <Loading label="Loading messages…" />
  );

  const rows = completeForm(() =>
    drawRows(
      {
        task,
        items,
        writing: writing?.id,
        answerableTurn: canAnswer(task) ? task.turn : undefined,
      },
      divider,
    ),
  );

  return (
    <Box flexDirection="column" gap="md">
      {controls}
      {!rows && <Failure>This page is too large to display.</Failure>}
      {rows && (rows.length ? rows : <Empty>No messages yet.</Empty>)}
      {rows && all && atEnd && task.unread && (
        <Action
          id="chat-read"
          label="Mark read through here"
          disabled={!state.connected}
          onPress={() =>
            controller.taskActions.unread.markRead(task, chat.cursor)
          }
        />
      )}
    </Box>
  );
}

/** Group adjacent rows while keeping the unread boundary visible. */
function drawRows(props: HistoryRows, divider?: number) {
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
  for (let index = props.items.length - 1; index >= 0; index--) {
    const row = drawRow(props, index);
    const nextGroup = rowGroup(props.items[index]);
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
