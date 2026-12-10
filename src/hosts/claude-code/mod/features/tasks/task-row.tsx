import {
  pinnedPlan,
  planProgress,
} from "../../../../../core/shared/tasks/plan.ts";
import { labelFromKey } from "../../../../../core/shared/text.ts";
import type { Task } from "../../../../../panel/app/state/types.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import {
  rowStatus,
  statusTone,
  type StatusTone,
} from "../../../../../panel/features/tasks/list/task-status.ts";
import { isPinned } from "../../../../../panel/features/tasks/pins/pin-order.ts";
import { Box, Button, Text } from "../../ui/elements.ts";
import { MenuButton, MenuItems } from "../../ui/menu.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";

/** The pane width from which rows name their worker. */
const WORKER_COLUMNS = 70;

/** The most of the width a row's details take, so titles keep the rest. */
const DETAILS_SHARE = 0.4;

/** The columns a row's dot, menu and gaps take. */
const ROW_CHROME = 6;

const TONE_COLORS: Record<Exclude<StatusTone, "quiet">, string> = {
  working: "success",
  queued: "inactive",
  attention: "warning",
};

type TaskRowProps = {
  task: Task;
  current: boolean;
  /** Whether the task is selected, while selecting. */
  picked?: boolean;
  /** The task's project, where the list mixes projects. */
  project?: string;
  onOpen: () => void;
  onPick: () => void;
  /** Moves a pinned task by one place, when it can. */
  moves?: { up?: () => void; down?: () => void };
};

/** The question the task's latest turn ended with, while it waits for an answer. */
function openAsk(task: Task) {
  const { reply } = task;

  return reply?.turn === task.turn && composerMode(task) === "idle"
    ? reply.ask
    : undefined;
}

/** A dot for a task that needs input, is working or has something unread. */
export function TaskDot({ task }: { task: Task }) {
  const tone = statusTone(rowStatus(task).kind);
  if (tone !== "quiet") return <Text color={TONE_COLORS[tone]}>●</Text>;

  return task.unread ? <Text color="suggestion">●</Text> : <Text> </Text>;
}

/** A task in the list, with its actions behind a menu. */
export function TaskRow({
  task,
  current,
  picked,
  project,
  onOpen,
  onPick,
  moves,
}: TaskRowProps) {
  const { controller, event } = view();
  const { taskActions } = controller;
  const pinned = isPinned(task);
  const { kind, label } = rowStatus(task);
  const plan = pinnedPlan(task.plan);
  const progress = plan && planProgress(plan.steps);
  const ask = openAsk(task);
  const selecting = picked !== undefined;
  const columns = event.props.bodyColumns;

  const details = [
    project,
    columns >= WORKER_COLUMNS && labelFromKey(task.worker_profile),
    progress && `${progress.done}/${progress.total}`,
    statusTone(kind) !== "quiet" && label,
  ].filter((detail) => typeof detail === "string");

  const aside = clip(details.join(" · "), Math.floor(columns * DETAILS_SHARE));

  const room =
    columns - ROW_CHROME - (aside ? aside.length + 1 : 0) - (selecting ? 4 : 0);

  return (
    <Box key={task.id} flexDirection="column">
      <Box columnGap={1}>
        {selecting && <Text>{picked ? "[x]" : "[ ]"}</Text>}
        <TaskDot task={task} />
        <Box flexGrow={1} flexShrink={1}>
          <Button
            key={`task-${task.id}`}
            label={task.title}
            plain
            onPress={selecting ? onPick : onOpen}
          >
            <Text bold={current || Boolean(task.unread)}>
              {clip(task.title, room)}
            </Text>
          </Button>
        </Box>
        {aside && <Text dimColor>{aside}</Text>}
        {!selecting && <MenuButton id={`task-${task.id}`} />}
      </Box>
      {ask && (
        <Box paddingLeft={2}>
          <Text color="warning" wrap="truncate-end">
            {ask}
          </Text>
        </Box>
      )}
      <MenuItems
        id={`task-${task.id}`}
        items={[
          { id: "select", label: "Select", onPress: onPick },
          {
            id: "read",
            label: task.unread ? "Mark read" : "Mark unread",
            onPress: () => taskActions.unread.toggle(task),
          },
          {
            id: "pin",
            label: pinned ? "Unpin" : "Pin",
            onPress: () => taskActions.pins.setPinned([task], !pinned),
          },
          ...(moves?.up
            ? [{ id: "up", label: "Move up", onPress: moves.up }]
            : []),
          ...(moves?.down
            ? [{ id: "down", label: "Move down", onPress: moves.down }]
            : []),
          {
            id: "archive",
            label: "Archive",
            onPress: () => taskActions.archive.archive([task]),
          },
        ]}
      />
    </Box>
  );
}
