import { projectApproved } from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import type { Tab, Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { MenuButton, MenuItems } from "../../ui/menu.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { Activity } from "../activity/activity.tsx";
import { Changes } from "../changes/changes.tsx";
import { ChatFooter } from "../chat/chat-footer.tsx";
import { chatTimeline, Timeline } from "../chat/timeline.tsx";
import { TaskDot } from "../tasks/task-row.tsx";
import { Details } from "./details.tsx";

const TABS: Record<Tab, string> = {
  chat: "Chat",
  activity: "Activity",
  changes: "Changes",
  details: "Details",
};

/** The columns the title row's button, menu, dot and gaps take. */
const TITLE_CHROME = 16;

const renameKey = (taskId: string) => `rename:${taskId}`;

/** The task's title, or a field that renames it. */
function Title({ task }: { task: Task }) {
  const { controller, local, event } = view();
  const key = renameKey(task.id);
  const draft = local.get<string | undefined>(key, undefined);

  if (draft === undefined) {
    return (
      <Text bold>
        {clip(task.title, event.props.bodyColumns - TITLE_CHROME)}
      </Text>
    );
  }

  return (
    <Field
      id={key}
      label="Title"
      value={draft}
      submitLabel="rename"
      autoFocus
      onInput={(value) => local.hold(key, value)}
      onSubmit={async (value) => {
        const title = value.trim();

        if (title && title !== task.title) {
          await controller.taskActions.rename(task, title);
        }

        local.set(key, undefined);
      }}
    />
  );
}

/** The open task's title, menu and notices. */
function TaskHeader({ task }: { task: Task }) {
  const { controller, local, state } = view();
  const { taskActions } = controller;

  const removed =
    state.projectsLoaded && !projectApproved(state.projects, task.repository);

  return (
    <Box flexDirection="column">
      <Box columnGap={1}>
        <Action
          id="task-back"
          label="‹ Tasks"
          quiet
          onPress={() => controller.selection.back()}
        />
        <TaskDot task={task} />
        <Box flexGrow={1}>
          <Title task={task} />
        </Box>
        <MenuButton id="task" />
      </Box>
      <MenuItems
        id="task"
        items={[
          {
            id: "rename",
            label: "Rename",
            onPress: () => local.set(renameKey(task.id), task.title),
          },
          {
            id: "read",
            label: task.unread ? "Mark read" : "Mark unread",
            onPress: () => taskActions.unread.toggle(task),
          },
          {
            id: "archive",
            label: task.archived_at ? "Unarchive" : "Archive",
            onPress: () => taskActions.archive.toggle(task),
          },
          {
            id: "handoff",
            label: "Bring to Claude Code",
            disabled: state.busy,
            onPress: () => controller.open({ kind: "handoff", task }),
          },
          {
            id: "delete",
            label: "Delete task",
            disabled: state.busy,
            onPress: () => controller.open({ kind: "delete", task }),
          },
        ]}
      />
      {task.archived_at && (
        <Box columnGap={2}>
          <Text dimColor>
            Archived {formatArchivedAt(task.archived_at, state.host)}
          </Text>
          <Action
            id="task-unarchive"
            label="Unarchive"
            quiet
            onPress={() => taskActions.archive.toggle(task)}
          />
        </Box>
      )}
      {removed && (
        <Text color="warning">
          Add this project again before starting another turn. You can still
          view its task history.
        </Text>
      )}
    </Box>
  );
}

/** Switches between the task's views. */
function Tabs({ task }: { task: Task }) {
  const { controller, state } = view();
  const { tab, changeCounts } = state;

  const files =
    changeCounts?.task === task.id ? (changeCounts.data?.files ?? 0) : 0;

  return (
    <Box columnGap={3}>
      {(Object.keys(TABS) as Tab[]).map((id) => (
        <Button
          key={`tab-${id}`}
          label={TABS[id]}
          plain
          onPress={() => controller.selection.setTab(id)}
        >
          <Text bold={id === tab} underline={id === tab} dimColor={id !== tab}>
            {TABS[id]}
            {id === "changes" && files > 0 ? ` ${files}` : ""}
          </Text>
        </Button>
      ))}
    </Box>
  );
}

/** The open task: its header, then one of its views. */
export function TaskPage({ task }: { task: Task }) {
  const { tab } = view().state;
  const timeline = tab === "chat" ? chatTimeline(task) : undefined;

  const content = {
    chat: () => <Timeline task={task} timeline={timeline} />,
    activity: () => <Activity task={task} />,
    changes: () => <Changes task={task} />,
    details: () => <Details task={task} />,
  };

  return (
    <Box flexDirection="column">
      <TaskHeader task={task} />
      <Tabs task={task} />
      <Box flexDirection="column" overflowY="scroll">
        {content[tab]()}
      </Box>
      {tab === "chat" && <ChatFooter task={task} timeline={timeline} />}
    </Box>
  );
}
