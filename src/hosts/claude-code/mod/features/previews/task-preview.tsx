import type { Task } from "../../../../../panel/app/state/types.ts";
import { rowStatus } from "../../../../../panel/features/tasks/list/task-status.ts";
import type { Previews } from "../../runtime/previews.ts";
import { IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { TaskDot } from "../tasks/task-dot.tsx";

type TaskPreviewProps = { task: Task; previews: Previews };

/** Show the full title and status to readers even when the drawing truncates it. */
export function TaskPreview({ task, previews }: TaskPreviewProps) {
  const { host, showTask } = view();
  const pinned = previews.pinned === task.id;

  return (
    <Box
      gap="sm"
      alignItems="center"
      paddingLeft={0.75}
      justifyContent="space-between"
    >
      <Box
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        width={0}
        gap={0.1}
        marginY={-0.2}
      >
        <Text size="footnote" dimColor wrap="truncate-end" maxLines={1}>
          Delegated Work
        </Text>
        <Box alignItems="center" minWidth={0} flexWrap="nowrap" columnGap={1}>
          <Text weight="semibold" wrap="truncate-end" maxLines={1}>
            {task.title}
          </Text>
          <TaskDot task={task} />
        </Box>
      </Box>
      <Box flexShrink={0} alignItems="center" gap="xs">
        <IconAction
          id="pin-preview"
          quiet
          icon={pinned ? "unpin" : "pin"}
          iconSize={14}
          label={pinned ? "Unpin" : "Pin"}
          onPress={() => previews.pin(task.id)}
        />
        <IconAction
          id="open-sidebar"
          quiet
          icon="expand-diagonal"
          iconSize={13.4}
          label={`Open in sidebar, ${task.title}, ${rowStatus(task).label}`}
          onPress={async () => {
            if (!previews.task(task.id)) return;
            await Promise.all([host.setExpanded(false), showTask(task.id)]);
          }}
        />
      </Box>
    </Box>
  );
}

/** Only the transcript needs a card. The composer supplies its own. */
export function HistoryCard(props: TaskPreviewProps) {
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="rgba(0,0,0,0)"
      backgroundColor="rgba(128,128,128,0.12)"
      paddingY={0.85}
      paddingX={0.75}
      marginTop={0.4}
      marginBottom={0.25}
    >
      <TaskPreview {...props} />
    </Box>
  );
}
