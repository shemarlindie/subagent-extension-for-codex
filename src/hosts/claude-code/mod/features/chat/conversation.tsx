import type { TimelineItem } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box, Select } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import {
  focusedTurn,
  focusTurn,
  showDesk,
  showPage,
} from "../inspector/navigation.ts";
import { chatTimeline } from "./chat-timeline.ts";
import { Timeline } from "./timeline.tsx";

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

/** A full scrolling reader, or a single turn without the live tail. */
export function Conversation({ task }: { task: Task }) {
  const { reader, controller } = view();
  const timeline = chatTimeline(task);
  const turns = conversationTurns(timeline?.items ?? []);
  const selected = focusedTurn();

  const available = Array.from(
    new Set(turns.filter((value) => value !== undefined)),
  ).sort((a, b) => b - a);

  const next = selected && available.findLast((turn) => turn > selected);
  const latest = !reader.atLatest || timeline?.chat.newer;
  const history = selected !== undefined;

  const request = task.pending_input && (
    <Action
      id="input-needed"
      label="Input needed"
      primary
      onPress={() => showPage("request")}
    />
  );

  const actions = (
    <Box alignItems="center" columnGap="xs">
      {!history && latest && (
        <Action
          id="show-latest"
          label="Latest"
          onPress={() => reader.showLatest()}
        />
      )}
      <Select
        key="conversation-turn"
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

  const footer = (
    <Box
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      columnGap="xs"
    >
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
      {request ?? (
        <Action id="conversation-reply" label="Reply" onPress={showDesk} />
      )}
    </Box>
  );

  return (
    <Page
      title="Conversation"
      subtitle={task.title}
      onBack={showDesk}
      backLabel="Task"
      actions={actions}
      footer={footer}
    >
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
      <Timeline task={task} timeline={timeline} turns={turns} turn={selected} />
    </Page>
  );
}
