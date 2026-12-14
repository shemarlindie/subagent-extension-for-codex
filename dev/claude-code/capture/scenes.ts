// Keys navigate to fixture views. Wait for data that can arrive after navigation.
export function captureScenes(global: boolean) {
  const list = [
    ...(global ? [] : ["task-back"]),
    { wait: "task-preview-stacked-questions" },
  ];

  const menu = [...list, "list-manage"];

  const projects = [
    ...menu,
    ...(global
      ? []
      : [
          "manage-all",
          { wait: "All conversations", absent: "manage-all" },
          "list-manage",
        ]),
    "manage-projects",
  ];

  const removal = [
    ...projects,
    "project-/demo/project",
    "project-remove",
    "toggle-remove-tasks",
    { wait: "toggle-discard-changes" },
  ];

  return {
    task: [
      ...(global ? ["task-preview-stacked-questions"] : []),
      { wait: "review-request", absent: "Loading messages…" },
    ],
    input: [
      ...(global ? ["task-preview-stacked-questions"] : []),
      "review-request",
      { wait: "question-step-0" },
    ],
    list,
    chat: [
      "conversation",
      { wait: "conversation-activity", absent: "Loading messages…" },
    ],
    changes: ["tab-changes", { wait: "added.txt", absent: "Loading…" }],
    settings: [
      ...menu,
      "manage-settings",
      "settings-task",
      { wait: "setting-task-worktree_branch_prefix" },
    ],
    checkout: [
      ...menu,
      "manage-advanced",
      "delegate-project",
      "delegate-project-group-/demo/mobile",
      { wait: "delegate-project-/demo/worktrees/d104/mobile" },
    ],
    projects: [
      ...projects,
      "project-/demo/mobile",
      { wait: "/demo/worktrees/d104/mobile" },
    ],
    removal,
    discard: [...removal, "review-changes", { wait: "All tasks" }],
  };
}

export function sceneTask(scene: string) {
  if (scene === "changes") return "preview-edit-log";

  return scene === "chat" ? "preview-plan" : undefined;
}
