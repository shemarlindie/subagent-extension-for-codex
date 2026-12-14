import { projectApproved } from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import type { Tab, Task } from "../../../../../panel/features/tasks/types.ts";
import { Frame } from "../../layout/frame.tsx";
import { backGap } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box, Select, Text } from "../../ui/elements.ts";
import { Menu } from "../../ui/menu.tsx";
import { Notice } from "../../ui/notice.tsx";
import { RenameField } from "../../ui/rename-field.tsx";
import { Tabs } from "../../ui/tabs.tsx";
import { view } from "../../ui/view.ts";
import { Activity } from "../activity/activity.tsx";
import { Changes } from "../changes/changes.tsx";
import { ChatFooter } from "../chat/chat-footer.tsx";
import { chatTimeline, Timeline } from "../chat/timeline.tsx";
import { TaskDot } from "../tasks/task-dot.tsx";
import { Details } from "./details.tsx";

const TABS: Record<Tab, string> = {
  chat: "Chat",
  activity: "Activity",
  changes: "Changes",
  details: "Details",
};

const views = Object.keys(TABS) as Tab[];

const renameKey = (taskId: string) => `rename:${taskId}`;

type TaskHeaderProps = { task: Task; compact?: boolean; latest?: boolean };

/** The compact row at the end of a timeline switches views in place. */
function TaskHeader({ task, compact, latest }: TaskHeaderProps) {
  const { controller, local, reader, event } = view();
  const { taskActions } = controller;
  const draft = compact ? undefined : local.get<string>(renameKey(task.id));

  const rename = async (value: string) => {
    const title = value.trim();
    if (title && title !== task.title) await taskActions.rename(task, title);
    local.set(renameKey(task.id), undefined);
  };

  return (
    <Box columnGap={backGap()} alignItems="center" minHeight={1.4}>
      {/* VS Code top-aligns a bare button. Center its box with the title. */}
      <Box flexShrink={0}>
        <IconAction
          id={compact ? "task-back-end" : "task-back"}
          icon="back"
          label="Tasks"
          onPress={() => reader.showList(event.props.scroll.offset)}
        />
      </Box>
      {draft === undefined ? (
        <Box
          width={0}
          flexGrow={1}
          flexWrap="nowrap"
          columnGap={1}
          alignItems="center"
        >
          <Text
            size={compact ? "body" : "heading"}
            weight={compact ? "medium" : "semibold"}
            wrap="truncate-end"
          >
            {task.title}
          </Text>
          <TaskDot task={task} />
        </Box>
      ) : (
        <RenameField
          id={renameKey(task.id)}
          placeholder="Task title"
          draft={draft}
          onSave={rename}
        />
      )}
      {latest && <LatestButton task={task} />}
      {compact ? <TaskViews task={task} compact /> : <TaskMenu task={task} />}
    </Box>
  );
}

/** Actions at the top of the task. */
function TaskMenu({ task }: { task: Task }) {
  const { controller, local, state } = view();
  const { taskActions } = controller;

  return (
    <Menu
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
  );
}

/** Why the open task can't go on as usual. */
function TaskNotices({ task }: { task: Task }) {
  const { controller, state } = view();

  const removed =
    state.projectsLoaded && !projectApproved(state.projects, task.repository);

  if (!task.archived_at && !removed) return null;

  return (
    <Box flexDirection="column" gap="xs">
      {task.archived_at && (
        <Notice
          tone="info"
          message={`Archived ${formatArchivedAt(task.archived_at, state.host)}`}
        >
          <Action
            id="task-unarchive"
            label="Unarchive"
            quiet
            onPress={() => controller.taskActions.archive.toggle(task)}
          />
        </Notice>
      )}
      {removed && (
        <Notice
          tone="warning"
          message="Add this project again before starting another turn. You can still view its task history."
        />
      )}
    </Box>
  );
}

/** Switches between the task's views. */
function TaskViews({ task, compact }: { task: Task; compact?: boolean }) {
  const { controller, state } = view();
  const { tab, changeCounts } = state;

  const files =
    changeCounts?.task === task.id ? changeCounts.data?.files : undefined;

  const tabs = views.map((id) => ({
    id,
    label: TABS[id],
    ...(id === "changes" && files ? { detail: String(files) } : {}),
  }));

  const select = (id: Tab) => controller.selection.setTab(id);

  return compact ? (
    <Select
      key="task-view"
      options={tabs.map(({ id, label, detail }) => ({
        value: id,
        label: detail ? `${label} ${detail}` : label,
      }))}
      value={tab}
      onSelect={(value) => select(value as Tab)}
    />
  ) : (
    <Tabs id="tab" tabs={tabs} current={tab} onSelect={select} />
  );
}

/** Returns to the end of Chat or Activity. */
function LatestButton({ task }: { task: Task }) {
  const { reader, state } = view();
  const unread = task.unread ? "Unread messages ↓" : "Latest message ↓";

  return (
    <Box justifyContent="center">
      <Action
        id="show-latest"
        label={state.tab === "chat" ? unread : "Latest activity ↓"}
        onPress={() => reader.showLatest()}
      />
    </Box>
  );
}

/** The open task: its header, then one of its views. */
export function TaskPage({ task }: { task: Task }) {
  const { reader, state, surface } = view();
  const { tab } = state;
  const timeline = tab === "chat" ? chatTimeline(task) : undefined;

  const content = {
    chat: () => <Timeline task={task} timeline={timeline} />,
    activity: () => <Activity task={task} />,
    changes: () => <Changes task={task} />,
    details: () => <Details task={task} />,
  };

  const desktop = surface === "desktop";
  const history = tab === "chat" || tab === "activity";
  const latest = history && !reader.atLatest;

  return (
    <Frame
      header={
        <Box flexDirection="column" gap="sm">
          <TaskHeader task={task} latest={desktop && latest} />
          <TaskViews task={task} />
        </Box>
      }
      fromEnd={tab === "chat"}
      footer={
        (tab === "chat" || (tab === "activity" && (desktop || latest))) && (
          <Box flexDirection="column" gap="sm">
            {!desktop && latest && <LatestButton task={task} />}
            {tab === "chat" && <ChatFooter task={task} timeline={timeline} />}
            {desktop && <TaskHeader task={task} compact />}
          </Box>
        )
      }
    >
      <Box flexDirection="column" gap="sm">
        <TaskNotices task={task} />
        {content[tab]()}
      </Box>
    </Frame>
  );
}
