import type { TaskDeletionPreview } from "../../../src/core/shared/tasks/deletion-contract.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { withPendingWork } from "../../../src/core/shared/tasks/pending-work.ts";
import { reportingSessionTree } from "./codex-reporting.ts";
import { missingTaskFolder } from "./project-scenarios.ts";

function gitResources(task: Task, projectRemoval: boolean) {
  if (
    task.workspace_strategy !== "worktree" ||
    (!task.workspace && !task.branch)
  ) {
    return;
  }

  const resources = { worktree: task.workspace, branch: task.branch };

  return missingTaskFolder(task)
    ? { retainedWorktree: { ...resources, missingCheckout: true as const } }
    : {
        ...resources,
        ...(projectRemoval &&
          task.workspace &&
          !task.workspace_removed && { changedFiles: 2, untrackedFiles: 1 }),
      };
}

/** The reporting fixture has a known session tree. Other recorded sessions cannot be verified. */
export function previewTaskDeletion(
  tasks: Task[],
  args: Record<string, unknown>,
): TaskDeletionPreview {
  const ids = Array.isArray(args.task_ids) ? args.task_ids : [];

  const repository =
    typeof args.repository === "string" ? args.repository : undefined;

  const missing = Array.isArray(args.missing)
    ? (args.missing as string[])
    : undefined;

  const includeSession = args.delete_agent_task === true;

  const paths = missing ?? (repository ? [repository] : undefined);

  const selected = tasks.filter((task) =>
    paths ? paths.includes(task.repository) : ids.includes(task.id),
  );

  const tree = selected.some(
    (task) => task.session_id === reportingSessionTree.root,
  );

  const recorded = selected.find(
    (task) => task.session_id && task.session_id !== reportingSessionTree.root,
  );

  const available = tree && !recorded;

  let message: string | undefined;

  if (!available) {
    if (recorded) {
      message = `Session files cannot be verified in the preview. Task: ${recorded.title}`;
    } else {
      message =
        selected.length === 1
          ? "This task has no recorded provider session."
          : "No selected task has a recorded provider session.";
    }
  }

  return {
    tasks: selected.map((task) =>
      withPendingWork(
        {
          id: task.id,
          title: task.title,
          repository: task.repository,
          ...gitResources(task, !!repository),
          ...(task.error_code === "execution_lost"
            ? { worktreeWarning: task.error }
            : {}),
          ...(includeSession &&
          available &&
          task.session_id === reportingSessionTree.root
            ? {
                session: {
                  id: reportingSessionTree.root,
                  provider: task.provider,
                  resources: [],
                  tree: reportingSessionTree,
                },
              }
            : {}),
          ...(!task.session_id ? { sessionRecorded: false as const } : {}),
        },
        task,
      ),
    ),
    includeSession,
    ...(repository ? { project: repository } : {}),
    ...(missing && { missing }),
    sessionDeletion: { available, message },
    ...(!includeSession || available ? { confirmation: "0".repeat(64) } : {}),
  };
}
