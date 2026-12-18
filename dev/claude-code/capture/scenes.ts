// Keys navigate to fixture views. Wait for data that can arrive after navigation.
export function captureScenes(global: boolean) {
  const list = [
    ...(global ? [] : ["task-back"]),
    { wait: "task-preview-stacked-questions" },
  ];

  const menu = [...list, "list-manage"];

  return {
    task: [
      ...(global ? ["task-preview-stacked-questions"] : []),
      { wait: "question-step-0", absent: "Loading messages…" },
    ],
    // Desk states, each on its own fixture task (sceneTask).
    running: [{ wait: "plan", absent: "Loading messages…" }],
    permission: [{ wait: "needs-you-trust", absent: "Loading messages…" }],
    oversized: [
      {
        wait: "permission:preview-oversized-request-allow",
        absent: "Loading…",
      },
    ],
    limit: [{ wait: "budget:preview-budget:cost-apply" }],
    answered: [
      { wait: "permission:preview-request-allow" },
      "permission:preview-request-allow",
      { wait: "Approved" },
    ],
    "wrap-up": [{ wait: "Claude Code answers this from chat." }],
    list,
    chat: [
      "conversation",
      { wait: "Conversation turn", absent: "Loading messages…" },
    ],
    changes: ["tab-changes", { wait: "added.txt", absent: "Loading…" }],
    worker: ["worker", { wait: "worker-compact" }],
    manage: [...menu, { wait: "manage-archived" }],
    finished: [{ wait: "task-handoff", absent: "Loading messages…" }],
    // Archive a finished task first. The fixture's other archives are in other projects.
    archived: [
      "menu-task",
      "task-archive",
      { wait: "list-manage" },
      "list-manage",
      "manage-archived",
      { wait: "unarchive-preview-codex-reporting", absent: "Loading…" },
    ],
    settings: [
      ...menu,
      "manage-settings",
      "settings-task",
      { wait: "setting-task-worktree_branch_prefix" },
    ],
  };
}

const SCENE_TASKS: Record<string, string> = {
  changes: "preview-edit-log",
  chat: "preview-plan",
  worker: "preview-plan",
  running: "preview-plan",
  permission: "preview-folder-trust",
  oversized: "preview-oversized-permission",
  limit: "preview-budget",
  answered: "preview-input",
  "wrap-up": "preview-wrap-up-ask",
  finished: "preview-codex-reporting",
  archived: "preview-codex-reporting",
};

export const sceneTask = (scene: string) => SCENE_TASKS[scene];
