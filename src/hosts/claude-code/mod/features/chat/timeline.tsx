import type { RenderElement } from "claude-code";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { planProgress } from "../../../../../core/shared/tasks/plan.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  composerMode,
  draftRow,
  responseOutcome,
  spentBudget,
  type TimelineItem,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { childTurns } from "../../../../../panel/features/tasks/chat/timeline/child-turns.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import { SKIPPED_ANSWER } from "../../../../../panel/features/tasks/controls/question-answers.ts";
import { workspaceFallbackReason } from "../../../../../panel/features/tasks/task-workspace.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import {
  NEW_MESSAGES_ID,
  newMessagesIndex,
} from "../../../../../panel/features/tasks/unread/new-messages.ts";
import { Action } from "../../ui/action.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Loading, Notice } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { BudgetNotice } from "./budget-notice.tsx";
import { ChildCard } from "./child-agents.tsx";
import { dismissNotice, noticeDismissed } from "./dismissed-notices.ts";
import { Message } from "./message.tsx";
import { Outcome } from "./outcome.tsx";
import { PendingInput } from "./pending-input.tsx";
import { PlanSteps } from "./plan.tsx";
import { Visual } from "./visual.tsx";

/** How many rows one drawing shows before the reader asks for more. */
const SHOWN_ROWS = 40;

const FALLBACK_NOTICES = "dw_dismissed_workspace_notices";

/** The open task's Chat as read so far, with its child agents placed. */
export function chatTimeline(task: Task) {
  const { chat, draft } = view().state;
  const taskChat = chat?.task === task.id ? chat : undefined;
  if (!taskChat) return undefined;

  const active = task.status === "running" || task.status === "waiting";

  const { timeline, pinned } = childTurns(
    taskChat.items,
    task.turn,
    active ? task.turn : undefined,
  );

  // Pending steers and queued messages show above the composer until sent.
  const waiting = new Set(
    [...task.pending_steers, ...task.queue].map((message) => message.id),
  );

  const items = timeline.filter(
    (item) => !(item.kind === "message" && waiting.has(item.id)),
  );

  const writing = taskChat.newer
    ? undefined
    : draftRow(task, draft, taskChat.items);

  return { chat: taskChat, items, writing, pinned };
}

export type ChatTimeline = NonNullable<ReturnType<typeof chatTimeline>>;

type RowProps = {
  task: Task;
  items: TimelineItem[];
  index: number;
  writing?: string;
  answerableTurn?: number;
};

/** One row of Chat. An outcome shows with the reply before it. */
function Row({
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
          worker={providerName(task.provider, state.workers)}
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
        <Outcome task={task} outcome={item} />
      );
    case "answers":
      return (
        <Box
          flexDirection="column"
          paddingX={1}
          backgroundColor="userMessageBackground"
        >
          <Text bold>{item.from === "parent" ? "Parent agent" : "You"}</Text>
          {item.answers.map(({ question, answer }) => (
            <Box flexDirection="column">
              <Text dimColor>{question}</Text>
              <Text italic={answer === SKIPPED_ANSWER}>
                {answer === SKIPPED_ANSWER ? "Skipped" : answer}
              </Text>
            </Box>
          ))}
        </Box>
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
      return <Visual taskId={task.id} item={item} />;
    case "child":
      return <ChildCard child={item} />;
    case "child-start":
      return (
        <Text dimColor>
          {item.name} started ·{" "}
          {formatOutcomeTimestamp(item.timestamp, state.host)}
        </Text>
      );
    case "note":
      return (
        <Text
          {...(item.note === "failure" ? { color: "error" } : {})}
          dimColor={item.note !== "failure"}
        >
          ── {item.text}
        </Text>
      );
  }
}

/** Says why a task that asked for a worktree edits its project directly. */
function WorkspaceNotice({ task }: { task: Task }) {
  const reason = workspaceFallbackReason(task);
  if (!reason || noticeDismissed(FALLBACK_NOTICES, task.id)) return null;

  return (
    <Notice>
      <Text>{reason}</Text>
      <Action
        id="workspace-dismiss"
        label="Dismiss"
        quiet
        onPress={() => dismissNotice(FALLBACK_NOTICES, task.id)}
      />
    </Notice>
  );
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

type TimelineProps = { task: Task; timeline: ChatTimeline | undefined };

/** The conversation, then any limit or request that waits on the user. */
export function Timeline({ task, timeline }: TimelineProps) {
  const { controller, local, reader } = view();
  if (!timeline) return <Loading label="Loading messages…" />;
  const { chat, writing } = timeline;
  const items = writing ? [...timeline.items, writing] : timeline.items;
  const spent = spentBudget(task);

  const answerableTurn =
    composerMode(task) === "idle" && !task.queue.length && !spent
      ? task.turn
      : undefined;

  const { newFrom } = reader;

  const divider =
    newFrom === undefined ? undefined : newMessagesIndex(items, newFrom);

  const shown = local.get(shownKey(task), SHOWN_ROWS);

  const first = Math.min(
    Math.max(0, items.length - shown),
    divider ?? Infinity,
  );

  const rows: (RenderElement | null)[] = [];

  // A full drawing cuts its last text, so draw the newest rows first.
  for (let index = items.length - 1; index >= first; index--) {
    const row = (
      <Row
        task={task}
        items={items}
        index={index}
        {...(writing ? { writing: writing.id } : {})}
        {...(answerableTurn === undefined ? {} : { answerableTurn })}
      />
    );

    if (row) rows.unshift(row);

    if (index === divider) {
      rows.unshift(
        <Box key={NEW_MESSAGES_ID}>
          <Text color="suggestion">── New ──</Text>
        </Box>,
      );
    }
  }

  return (
    <Box flexDirection="column" gap={1}>
      <Earlier task={task} chat={chat} hidden={first > 0} />
      <WorkspaceNotice task={task} />
      {rows.length ? rows : <Help>No messages yet.</Help>}
      {chat.newer && (
        <Action
          id="chat-newer"
          label={chat.loadingNewer ? "Loading…" : "Load newer messages"}
          quiet
          disabled={chat.loadingNewer}
          onPress={() => controller.taskDetails.loadNewerChat()}
        />
      )}
      {spent && <BudgetNotice task={task} spent={spent} />}
      <PendingInput task={task} />
    </Box>
  );
}

/** Child agents at work in the open task. */
export const pinnedChildren = (timeline?: ChatTimeline): ChatChild[] =>
  timeline?.pinned ?? [];
