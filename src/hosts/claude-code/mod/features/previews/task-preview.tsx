import type { PreviewTask } from "../../../../../core/shared/tasks/task-previews.ts";
import { PANE_TITLE } from "../../runtime/host.ts";
import type { Previews } from "../../runtime/previews.ts";
import { IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { TaskDot } from "../tasks/task-dot.tsx";

type TaskPreviewProps = { task: PreviewTask; previews: Previews };

/** Show the full title and status to readers even when the drawing truncates it. */
export function TaskPreview({ task, previews }: TaskPreviewProps) {
  const { host, showTask } = view();
  const composerPinned = previews.composerPin === task.id;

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
          {PANE_TITLE}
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
          id="composer-pin"
          quiet
          icon={composerPinned ? "unpin" : "pin"}
          label={composerPinned ? "Unpin" : "Pin"}
          onPress={() => previews.toggleComposerPin(task.id)}
        />
        <IconAction
          id="open-sidebar"
          quiet
          icon="expand-diagonal"
          iconSize={13.4}
          label={`Open in sidebar, ${task.title}, ${task.label}${task.unread ? ", Unread" : ""}`}
          onPress={async () => {
            if (!previews.task(task.id)) return;
            await Promise.all([host.openPane(), showTask(task.id, true)]);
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
