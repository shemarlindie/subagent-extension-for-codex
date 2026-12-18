import { activityRows } from "../../../../../core/shared/tasks/activity/activity-timeline.ts";
import {
  conversation,
  REQUEST_ID,
} from "../../../../../core/shared/tasks/conversation/messages.ts";
import { activityGroupProps } from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import {
  describeDropped,
  EVENT_TAIL_SIZE,
} from "../../../../../panel/features/tasks/activity/event-history.ts";
import { messageAttachments } from "../../../../../panel/features/tasks/chat/chat-state.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box, Select } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { HistoryLinks, rowPage } from "../../ui/history-links.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { oneLine } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { chatTimeline } from "../chat/chat-timeline.ts";
import { ChildCard } from "../chat/child-agents.tsx";
import { CommandText } from "../chat/message.tsx";
import { showConversation, showDesk } from "../inspector/navigation.ts";
import { ActivityGroupRow } from "./activity-group-row.tsx";
import {
  activityRange,
  rangeTurns,
  type ActivityRange,
} from "./activity-range.ts";
import {
  EventFooter,
  EventPage,
  openEvent,
  shownEvent,
} from "./event-page.tsx";

/** The first message is task data with no recorded event, so it has its own page. */
const REQUEST = "request";

const LATEST = "latest";

const requestText = (task: Task) => conversation(task, [])[0].text;

/** Returns to the latest activity at its newest events. */
function showLatest() {
  const { controller, local } = view();
  controller.taskDetails.showLatest();
  local.clear("preview:events:");
}

/** Says that older events are missing, and what they were. */
function TrimmedNote({ turn, dropped }: ActivityRange) {
  const tally = dropped ? describeDropped(dropped) : undefined;

  return (
    <Help>
      {[
        turn === undefined
          ? `Showing the most recent ${EVENT_TAIL_SIZE} events.`
          : `Showing the last ${EVENT_TAIL_SIZE} events of turn ${turn}.`,
        ...(tally ? [tally.headline] : []),
        ...(tally?.details.length ? [`${tally.details.join(" · ")}.`] : []),
      ].join(" ")}
    </Help>
  );
}

/** The task's first message and its files. */
function InitialRequest({ task }: { task: Task }) {
  const { state } = view();
  const files = messageAttachments(state.chat, task.id).get(REQUEST_ID);

  return (
    <Page
      title="Initial request"
      subtitle={`Turn 1 · ${formatActivityTime(task.created_at, state.host)}`}
      backLabel="Activity"
      onBack={() => openEvent()}
      footer={<EventFooter />}
    >
      <Box flexDirection="column" gap="sm">
        <CommandText text={requestText(task)} />
        {files && <MessageAttachments taskId={task.id} attachments={files} />}
      </Box>
    </Page>
  );
}

/** A turn whose read failed, kept until the reader chooses again. */
const FAILED_TURN = "preview:activity-failed";

type FailedTurn = { turn: number; error: string };

type RangePickerProps = {
  task: Task;
  range: ActivityRange;
  rows: ReturnType<typeof activityRows>;
  page: ReturnType<typeof rowPage>;
};

/** Chooses the latest activity or one turn's, with the times it spans. */
function RangePicker({ task, range, rows, page }: RangePickerProps) {
  const { controller, state, local } = view();
  const { turn, loading } = range;
  const turns = rangeTurns(task, turn);
  const failed = local.get<FailedTurn>(FAILED_TURN);

  const times = [
    ...new Set(
      [rows[0], rows.at(-1)].flatMap((row) =>
        row ? [formatActivityTime(row.timestamp, state.host)] : [],
      ),
    ),
  ].join(" to ");

  // A turn reads from its start, the latest activity from its newest events.
  const choose = async (value: string) => {
    local.hold(FAILED_TURN, undefined);
    if (value === LATEST) return showLatest();
    const next = Number(value);

    try {
      await controller.taskDetails.viewTurn(next);
    } catch (error) {
      // The controller returns to the latest activity, so offer the turn again.
      const current = controller.getSnapshot();
      if (current.selected !== task.id || current.activityFocus) return;

      local.set(FAILED_TURN, {
        turn: next,
        error: errorMessage(error),
      } satisfies FailedTurn);
    }
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Box
        columnGap="sm"
        rowGap="xs"
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
      >
        {turns.length > 0 && (
          <Select
            key="Activity range"
            value={turn === undefined ? LATEST : String(turn)}
            options={[
              { value: LATEST, label: "Latest events" },
              ...turns.map((item) => ({
                value: String(item),
                label: `Turn ${item}`,
              })),
            ]}
            onSelect={(value) => controller.run(() => choose(value))}
          />
        )}
        <HistoryLinks page={page} />
        {!loading && times && <Help>{times}</Help>}
      </Box>
      {failed && turn === undefined && (
        <Box columnGap="sm" alignItems="center" flexWrap="wrap">
          <Failure>
            Couldn’t load turn {failed.turn} activity. {failed.error}
          </Failure>
          <Action
            id="activity-retry"
            label="Retry"
            quiet
            onPress={() => choose(String(failed.turn))}
          />
        </Box>
      )}
    </Box>
  );
}

/**
 * What the task did, oldest first, from its recorded events. Each row opens
 * its own page.
 */
export function Activity({ task }: { task: Task }) {
  const { state } = view();
  const shown = shownEvent();
  if (shown?.group === REQUEST) return <InitialRequest task={task} />;

  const range = activityRange(task, state);
  const { turn, events, dropped, loading } = range;
  const rows = loading ? [] : activityRows(events, task.provider === "codex");
  const attachments = messageAttachments(state.chat, task.id);

  const context = {
    events,
    attachments,
    running:
      turn === undefined && task.status === "running" && !task.pending_input,
    runtimeMs: task.runtime_ms,
  };

  const rowProps = (row: (typeof rows)[number]) =>
    activityGroupProps(row, context);

  if (shown && !loading) {
    return (
      <EventPage
        task={task}
        range={range}
        rows={rows}
        rowProps={rowProps}
        shown={shown}
      />
    );
  }

  const latest = turn === undefined;

  const page = rowPage(`events:${turn ?? ""}`, rows, (row) => row.group.id, {
    live: latest,
  });

  const { earlier } = page;
  const showRequest = !earlier && !dropped && (turn ?? 1) === 1;

  const content = () => {
    if (loading) {
      return (
        <Loading
          label={
            latest ? "Loading activity…" : `Loading turn ${turn} activity…`
          }
        />
      );
    }

    if (!rows.length && !showRequest) {
      return (
        <Empty>
          {latest
            ? "No activity recorded yet."
            : `No activity recorded for turn ${turn}.`}
        </Empty>
      );
    }

    return (
      <Box flexDirection="column">
        {showRequest && (
          <NavRow
            id="activity-request"
            icon="current"
            label="Initial request"
            subtitle={oneLine(requestText(task))}
            detail={formatActivityTime(task.created_at, state.host)}
            onPress={() => openEvent({ group: REQUEST })}
          />
        )}
        {page.rows.map((row) => (
          <ActivityGroupRow
            {...rowProps(row)}
            onPress={() => openEvent({ group: row.group.id })}
          />
        ))}
      </Box>
    );
  };

  return (
    <Page
      title="Activity"
      subtitle={task.title}
      backLabel={latest ? "Task" : "Latest events"}
      onBack={latest ? showDesk : showLatest}
      actions={
        latest && (
          <Action
            id="activity-conversation-link"
            label="Conversation"
            quiet
            onPress={showConversation}
          />
        )
      }
    >
      <Box flexDirection="column" gap="sm">
        <RangePicker task={task} range={range} rows={rows} page={page} />
        {events.length === EVENT_TAIL_SIZE && <TrimmedNote {...range} />}
      </Box>
      {latest &&
        chatTimeline(task)?.pinned.map((child) => (
          <ChildCard child={child} live />
        ))}
      {content()}
    </Page>
  );
}
