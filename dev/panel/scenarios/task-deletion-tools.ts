import type { TaskDeletionPreview } from "../../../src/core/shared/tasks/deletion-contract.ts";
import { taskDeletionBlocker } from "../../../src/core/shared/tasks/deletion.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { reportingSessionTree } from "./codex-reporting.ts";

/** The reporting fixture has a known session tree. Other recorded sessions cannot be verified. */
export function previewTaskDeletion(
  tasks: Task[],
  args: Record<string, unknown>,
): TaskDeletionPreview {
  const ids = Array.isArray(args.task_ids) ? args.task_ids : [];

  const repository =
    typeof args.repository === "string" ? args.repository : undefined;

  const includeSession = args.delete_agent_task === true;

  const selected = tasks.filter((task) =>
    repository ? task.repository === repository : ids.includes(task.id),
  );

  const tree = selected.some(
    (task) => task.session_id === reportingSessionTree.root,
  );

  const recorded = selected.find(
    (task) => task.session_id && task.session_id !== reportingSessionTree.root,
  );

  const blocked = taskDeletionBlocker(
    selected,
    (task) =>
      task.status === "running" ||
      task.status === "starting" ||
      task.status === "waiting",
  );

  const available = !blocked && tree && !recorded;

  let message: string | undefined;

  if (!blocked && !available) {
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
    tasks: selected.map((task) => ({
      id: task.id,
      title: task.title,
      repository: task.repository,
      ...(task.workspace_strategy === "worktree"
        ? { worktree: task.workspace, branch: task.branch }
        : {}),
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
    })),
    includeSession,
    ...(repository ? { project: repository } : {}),
    blocked,
    sessionDeletion: { available, message },
    ...(!blocked && (!includeSession || available)
      ? { confirmation: "0".repeat(64) }
      : {}),
  };
}
