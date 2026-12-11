import {
  pinnedPlan,
  planProgress,
} from "../../../../../core/shared/tasks/plan.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { Task } from "../../../../../panel/app/state/types.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import {
  rowStatus,
  statusTone,
  type StatusTone,
} from "../../../../../panel/features/tasks/list/task-status.ts";
import { isPinned } from "../../../../../panel/features/tasks/pins/pin-order.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Icon, type IconName } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { Menu } from "../../ui/menu.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { clip } from "../../ui/text.ts";
import { isRoomy, view } from "../../ui/view.ts";

/** The pane width from which rows name their worker. */
const WORKER_COLUMNS = 70;

/** The most details show, so titles keep the rest of the row. */
const DETAILS_CHARS = 40;
const NARROW_DETAILS_CHARS = 16;

const TONE_COLORS: Record<Exclude<StatusTone, "quiet">, string> = {
  working: "success",
  queued: "inactive",
  attention: "warning",
};

const WORKER_ICONS: Partial<Record<string, IconName>> = {
  researcher: "researcher",
  reviewer: "reviewer",
  implementer: "implementer",
};

const workerIcon = (profile: string): IconName =>
  WORKER_ICONS[profile] ?? "worker";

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

type TaskDotProps = {
  task: Task;
  /** Draws a muted dot for a task that has nothing to show. */
  always?: boolean;
};

/** A dot for a task that needs input, is working or has something unread. */
export function TaskDot({ task, always = false }: TaskDotProps) {
  const tone = statusTone(rowStatus(task).kind);
  const unread = task.unread ? "suggestion" : undefined;
  const color = tone === "quiet" ? unread : TONE_COLORS[tone];

  if (!color && !always) return null;

  return (
    <Text size="footnote" {...(color ? { color } : { dimColor: true })}>
      ●
    </Text>
  );
}

/** What a row says after its title, as far as it fits. */
function rowDetails(task: Task, project: string | undefined) {
  const { kind, label } = rowStatus(task);
  const plan = pinnedPlan(task.plan);
  const progress = plan && planProgress(plan.steps);

  const details = [
    project,
    view().event.props.bodyColumns >= WORKER_COLUMNS &&
      titleCase(task.worker_profile),
    progress && `${progress.done}/${progress.total}`,
    statusTone(kind) !== "quiet" && label,
  ].filter((detail) => typeof detail === "string");

  return clip(
    details.join(" · "),
    isRoomy() ? DETAILS_CHARS : NARROW_DETAILS_CHARS,
  );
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
  const { controller, state } = view();
  const { taskActions } = controller;
  const pinned = isPinned(task);
  const ask = openAsk(task);
  const selecting = picked !== undefined;
  const details = rowDetails(task, project);

  return (
    <Box key={task.id} alignItems="flex-start">
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <RowButton
          id={`task-${task.id}`}
          label={task.title}
          onPress={selecting ? onPick : onOpen}
        >
          <Box
            columnGap="sm"
            alignItems="flex-start"
            flexGrow={1}
            flexShrink={1}
          >
            <Marked
              lines
              mark={
                selecting ? (
                  <Icon name={picked ? "checkbox-on" : "checkbox-off"} />
                ) : (
                  <TaskDot task={task} />
                )
              }
            >
              <Box
                columnGap={1}
                flexGrow={1}
                flexShrink={1}
                alignItems="flex-start"
              >
                {state.panelSettings.row_icons && (
                  <Box height={1} alignItems="center" flexShrink={0}>
                    <Icon name={workerIcon(task.worker_profile)} dim />
                  </Box>
                )}
                <Box flexDirection="column" flexShrink={1}>
                  <Text
                    weight={current || task.unread ? "semibold" : "regular"}
                    wrap="truncate-end"
                  >
                    {task.title}
                  </Text>
                  {ask && (
                    <Text color="warning" size="footnote" wrap="truncate-end">
                      {ask}
                    </Text>
                  )}
                </Box>
              </Box>
            </Marked>
            {details && (
              <Box flexShrink={0} height={1} alignItems="center">
                <Text dimColor size="footnote" tabular>
                  {details}
                </Text>
              </Box>
            )}
          </Box>
        </RowButton>
      </Box>
      {!selecting && (
        // Centers the button on the row's first line.
        <Box flexShrink={0} paddingTop={0.2}>
          <Menu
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
      )}
    </Box>
  );
}
