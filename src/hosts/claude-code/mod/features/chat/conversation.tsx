import {
  spentBudget,
  type TimelineItem,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { statusTone } from "../../../../../panel/features/tasks/list/task-status.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page, PageLinks } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box, Select, Text } from "../../ui/elements.ts";
import { HistoryLinks } from "../../ui/history-links.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { oneLine } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import {
  focusedTurn,
  focusTurn,
  showDesk,
  showPage,
  taskHeading,
} from "../inspector/navigation.ts";
import { chatTimeline } from "./chat-timeline.ts";
import { openComposer } from "./composer.tsx";
import { historyPage, Timeline } from "./timeline.tsx";

/** Notes, visuals and answers belong to the surrounding turn. */
function conversationTurns(items: TimelineItem[]) {
  const first = items.find(
    (item) => item.kind === "message" || item.kind === "outcome",
  );

  let turn = first?.kind === "message" ? first.message.turn : first?.turn;

  return items.map((item) => {
    if (item.kind === "message") turn = item.message.turn;

    if (item.kind === "outcome") turn = item.turn;

    return item.kind === "child" ? item.turn : turn;
  });
}

/** Go directly to the decision that blocks a reply. */
function ReplyAction({ task }: { task: Task }) {
  if (task.pending_input) {
    return (
      <Action
        id="input-needed"
        label="Input needed"
        primary
        onPress={() => showPage("request")}
      />
    );
  }

  if (spentBudget(task)) {
    return (
      <Action id="review-limits" label="Review limits" onPress={showDesk} />
    );
  }

  return (
    <Action
      id="conversation-reply"
      label="Reply"
      onPress={() => openComposer(task)}
    />
  );
}

/** A full scrolling reader, or a single turn without the live tail. */
export function Conversation({ task }: { task: Task }) {
  const { controller } = view();
  const timeline = chatTimeline(task);
  const turns = conversationTurns(timeline?.items ?? []);
  const selected = focusedTurn();
  const page = historyPage(task, timeline, turns, selected);

  const available = Array.from(
    new Set(turns.filter((value) => value !== undefined)),
  ).sort((a, b) => b - a);

  const next = selected && available.findLast((turn) => turn > selected);

  const history = selected !== undefined;

  const actions = (
    <Box alignItems="center" columnGap="xs">
      <Select
        key="Conversation turn"
        value={selected ? String(selected) : "all"}
        options={[
          { value: "all", label: "All turns" },
          ...available.map((turn) => ({
            value: String(turn),
            label: `Turn ${turn}`,
          })),
        ]}
        onSelect={(value) =>
          focusTurn(value === "all" ? undefined : Number(value))
        }
      />
    </Box>
  );

  const links = (
    <PageLinks>
      {history ? (
        <Action
          id="all-turns"
          icon="back"
          label="All messages"
          quiet
          onPress={() => focusTurn()}
        />
      ) : (
        <Action
          id="conversation-activity"
          label="Activity"
          quiet
          onPress={() => showPage("activity")}
        />
      )}
      {history && next && (
        <Action id="next-turn" label="Next" onPress={() => focusTurn(next)} />
      )}
      {page?.links && <HistoryLinks page={page.links} />}
      <ReplyAction task={task} />
    </PageLinks>
  );

  const status = page?.status;
  const working = status && statusTone(status.kind) === "working";

  const footer = status && (
    <Box>
      <Marked mark={<Icon name={working ? "working" : "pending"} dim />}>
        <Box width={0} flexGrow={1}>
          <Text dimColor size="footnote" wrap="truncate-end">
            {oneLine(status.label)}
          </Text>
        </Box>
      </Marked>
    </Box>
  );

  return (
    <Page
      title="Conversation"
      {...taskHeading(task)}
      actions={actions}
      footer={footer}
    >
      {links}
      {selected && (
        <Box justifyContent="space-between" alignItems="center">
          <Action
            id="turn-activity"
            label={`Turn ${selected} activity`}
            quiet
            onPress={() => controller.taskDetails.viewTurn(selected)}
          />
        </Box>
      )}
      <Timeline task={task} page={page} />
    </Page>
  );
}
