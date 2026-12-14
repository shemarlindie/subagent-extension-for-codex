import { pinnedPlan } from "../../../../../core/shared/tasks/plan.ts";
import { rowStatus } from "../../../../../core/shared/tasks/task-status.ts";
import {
  projectApproved,
  projectScopeName,
} from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import { spentBudget } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { FALLBACK_NOTICES } from "../../../../../panel/features/tasks/chat/notice-keys.ts";
import { workspaceFallbackReason } from "../../../../../panel/features/tasks/task-workspace.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Frame } from "../../layout/frame.tsx";
import { Heading } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { Notice } from "../../ui/notice.tsx";
import { isShort, view } from "../../ui/view.ts";
import { fileCount } from "../changes/file-list.tsx";
import { BudgetNotice } from "../chat/budget-notice.tsx";
import { chatTimeline } from "../chat/chat-timeline.ts";
import { LiveChildren } from "../chat/child-agents.tsx";
import { Composer } from "../chat/composer.tsx";
import { dismissNotice, noticeDismissed } from "../chat/dismissed-notices.ts";
import { FolderTrustNotice } from "../chat/folder-trust-notice.tsx";
import { LatestUpdate } from "../chat/latest-update.tsx";
import { RequestCard, RequestResult } from "../chat/pending-input.tsx";
import { PlanCard } from "../chat/plan.tsx";
import { QueueButton } from "../chat/queue.tsx";
import { TaskTitle } from "../tasks/task-dot.tsx";
import { Handoff } from "./handoff.tsx";
import { showPage, taskLinks } from "./navigation.ts";

type DeskProps = { task: Task; short: boolean };

/** Current status, project and branch with a single route to management. */
function DeskHeader({ task, short }: DeskProps) {
  const { controller, state } = view();

  const scope = [
    projectScopeName(task.repository, state.projects),
    task.branch ?? task.checkout_branch,
  ];

  return (
    <Heading
      title={<TaskTitle task={task} heading />}
      subtitle={
        short
          ? undefined
          : [rowStatus(task).label, ...scope].filter(Boolean).join(" · ")
      }
      back={{
        id: "task-back",
        label: "Tasks",
        onPress: () => controller.selection.showList(),
      }}
      actions={
        <IconAction
          id="menu-task"
          icon="more"
          label="Task actions"
          onPress={() => showPage("actions")}
        />
      }
    />
  );
}

function Destinations({ task }: { task: Task }) {
  const { changeCounts } = view().state;

  const files =
    changeCounts?.task === task.id ? changeCounts.data?.files : undefined;

  const count = files === undefined ? undefined : fileCount(files);
  const turns = `${task.turn} turn${task.turn === 1 ? "" : "s"}`;

  return (
    <Box flexDirection="column">
      <NavRow
        id="conversation"
        {...taskLinks.conversation}
        detail={task.unread ? "Unread" : turns}
      />
      <NavRow
        id="tab-activity"
        {...taskLinks.activity}
        detail={`Turn ${task.turn}`}
      />
      <NavRow id="tab-changes" {...taskLinks.changes} detail={count} />
      <NavRow id="tab-details" {...taskLinks.details} />
      {task.status === "completed" && <Handoff task={task} />}
    </Box>
  );
}

/** Says why a task that asked for a worktree edits its project directly. */
function WorkspaceNotice({ task }: { task: Task }) {
  const reason = workspaceFallbackReason(task);
  if (!reason || noticeDismissed(FALLBACK_NOTICES, task.id)) return null;

  return (
    <Notice tone="warning" message={reason}>
      <IconAction
        id="workspace-dismiss"
        icon="close"
        label="Dismiss"
        onPress={() => dismissNotice(FALLBACK_NOTICES, task.id)}
      />
    </Notice>
  );
}

/** Keep decisions and the latest worker update within reach of the composer. */
export function Desk({ task }: { task: Task }) {
  const { controller, state } = view();
  const short = isShort();
  const timeline = chatTimeline(task);
  const plan = pinnedPlan(task.plan);
  const spent = spentBudget(task);
  const focusRequest = short && Boolean(task.pending_input);

  const removed =
    state.projectsLoaded && !projectApproved(state.projects, task.repository);

  return (
    <Frame
      header={<DeskHeader task={task} short={short} />}
      footer={spent ? <QueueButton task={task} /> : <Composer task={task} />}
    >
      <Box flexDirection="column" gap={short ? "sm" : "md"}>
        {!task.pending_input && <RequestResult task={task} />}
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
        <WorkspaceNotice task={task} />
        <FolderTrustNotice task={task} />
        {spent ? (
          <BudgetNotice task={task} spent={spent} />
        ) : (
          !focusRequest && (
            <LatestUpdate task={task} timeline={timeline} short={short} />
          )
        )}
        <RequestCard task={task} />
        <LiveChildren agents={timeline?.pinned ?? []} />
        {plan && !focusRequest && (
          <PlanCard
            plan={plan}
            compact={short || Boolean(task.pending_input)}
          />
        )}
        <Destinations task={task} />
      </Box>
    </Frame>
  );
}
