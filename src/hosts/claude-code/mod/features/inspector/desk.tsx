import { projectScopeName } from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import { chatStatus } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { FALLBACK_NOTICES } from "../../../../../panel/features/tasks/chat/notice-keys.ts";
import { workspaceFallbackReason } from "../../../../../panel/features/tasks/task-workspace.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Frame } from "../../layout/frame.tsx";
import { Heading } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { Notice } from "../../ui/notice.tsx";
import { view } from "../../ui/view.ts";
import { ChangeSummary } from "../changes/file-list.tsx";
import { dismissNotice, noticeDismissed } from "../chat/dismissed-notices.ts";
import { LatestUpdate } from "../chat/latest-update.tsx";
import { CurrentStep } from "../chat/plan.tsx";
import { Stop } from "../chat/stop.tsx";
import { PlanMeter } from "../providers/plan-usage-meter.tsx";
import { TaskTitle } from "../tasks/task-dot.tsx";
import { Handoff } from "./handoff.tsx";
import { showPage, taskLinks } from "./navigation.ts";
import { NeedsYou } from "./needs-you.tsx";
import { workerSummary } from "./worker-page.tsx";

/** Current status, project and branch with a single route to management. */
function DeskHeader({ task }: { task: Task }) {
  const { controller, state } = view();

  const scope = [
    projectScopeName(task.repository, state.projects),
    task.branch ?? task.checkout_branch,
  ];

  return (
    <Heading
      title={<TaskTitle task={task} heading />}
      subtitle={scope.filter(Boolean).join(" · ")}
      back={{
        id: "task-back",
        label: "Tasks",
        onPress: () => controller.selection.showList(),
      }}
      actions={
        <Box alignItems="center" columnGap="xs">
          <Stop task={task} />
          <IconAction
            id="menu-task"
            icon="more"
            label="Task actions"
            onPress={() => showPage("actions")}
          />
        </Box>
      }
    />
  );
}

function Destinations({ task }: { task: Task }) {
  const { changeCounts } = view().state;

  const counts = changeCounts?.task === task.id ? changeCounts.data : undefined;
  const turns = `${task.turn} turn${task.turn === 1 ? "" : "s"}`;

  return (
    <Box flexDirection="column">
      <NavRow
        id="conversation"
        {...taskLinks.conversation}
        detail={task.unread ? "Unread" : turns}
      />
      <NavRow
        id="tab-changes"
        {...taskLinks.changes}
        detail={counts && <ChangeSummary {...counts} />}
      />
      <NavRow id="worker" {...taskLinks.worker} detail={workerSummary(task)} />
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

/**
 * Where the task stands, from what stays longest to what comes and goes, so
 * nothing above moves when an action appears or clears. Claude Code steers
 * the worker, so the desk has no composer.
 */
export function Desk({ task }: { task: Task }) {
  const { controller, state } = view();
  // A finished plan stays until its turn ends, when the service clears it.
  const { plan } = task;
  const stopError = controller.session.get("task", task.id).composerError;

  return (
    <Frame
      header={<DeskHeader task={task} />}
      footer={
        task.provider === "codex" && (
          <PlanMeter onOpen={() => showPage("usage")} />
        )
      }
    >
      <Box flexDirection="column" gap="md">
        <Destinations task={task} />
        {plan && (
          <CurrentStep
            plan={plan}
            working={task.status === "running"}
            status={chatStatus(task, state.events)}
          />
        )}
        <LatestUpdate task={task} />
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
        {stopError && <Failure>{stopError}</Failure>}
        <WorkspaceNotice task={task} />
        <NeedsYou task={task} />
      </Box>
    </Frame>
  );
}
