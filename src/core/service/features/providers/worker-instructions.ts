import { readOnlyRole, type Task } from "../../../shared/tasks/model.ts";

function workspaceRule(task: Task) {
  if (task.workspace_strategy !== "current_repo") {
    return "Never modify the primary checkout.";
  }

  const gitContext =
    task.no_git || !task.base_commit
      ? "There is no Git history to restore changes from."
      : "The checkout can include staged, unstaged and untracked files.";

  return `You share this folder with the user. Edits apply directly. Check for user edits between turns. Preserve unrelated files and changes. ${gitContext}`;
}

/** Compose a worker's native instructions from the saved task, with its custom profile text last. */
export function workerInstructions(
  task: Task,
  ...providerInstructions: string[]
) {
  const sections = [
    `You are a delegated worker running inside Subagent Extension for Codex. The user communicates through the parent chat and the extension panel. Your parent agent reads your replies in the task conversation. Task ID: ${task.id}. Parent conversation: ${task.conversation_id ?? "unavailable"}. Workspace: ${task.workspace}.`,
    `You are an independent ${task.worker_profile}. Work only in the provided task workspace, apart from reading the files that messages attach, which are read-only. Read attached files as needed for the task. ${workspaceRule(task)}`,
    ...(readOnlyRole(task.worker_profile)
      ? [
          "Report findings and recommended changes, and leave the edits to the user and Codex. Never offer to make them yourself, including in wrap_up.",
        ]
      : []),
    "When you mention a workspace file, link it in Markdown with its workspace-relative path and an optional :line suffix, such as [queue.ts](src/queue.ts:42).",
    "End each turn with a plain reply that says what you did, what you found and what is left.",
    ...providerInstructions,
  ];

  if (task.profile_instructions) {
    sections.push(
      `The user's custom instructions for the ${task.worker_profile} profile:\n${task.profile_instructions}`,
    );
  }

  return sections.join("\n\n");
}
