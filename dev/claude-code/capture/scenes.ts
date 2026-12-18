// Keys navigate to fixture views. Wait for data that can arrive after navigation.
export function captureScenes(global: boolean) {
  const list = [
    ...(global ? [] : ["task-back"]),
    { wait: "task-preview-stacked-questions" },
  ];

  const menu = [...list, "list-manage"];

  const projects = [...list, "projects", { wait: "project-add" }];

  const removal = [
    ...projects,
    "project-/demo/project",
    "project-remove",
    "toggle-remove-tasks",
    { wait: "review-changes" },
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
      ...list,
      ...(global
        ? []
        : [
            "list-manage",
            "manage-all",
            { wait: "All conversations", absent: "manage-all" },
          ]),
      "new-task",
      "new-task-workspace",
      "new-task-project",
      "new-task-project-group-/demo/mobile",
      { wait: "new-task-project-/demo/worktrees/d104/mobile" },
    ],
    projects: [
      ...projects,
      "project-/demo/mobile",
      { wait: "/demo/worktrees/d104/mobile" },
    ],
    removal,
    discard: [...removal, "form-submit", { wait: "toggle-discard-changes" }],
  };
}

export function sceneTask(scene: string) {
  if (scene === "changes") return "preview-edit-log";

  return scene === "chat" ? "preview-plan" : undefined;
}
