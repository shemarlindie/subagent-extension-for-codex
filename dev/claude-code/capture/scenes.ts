// Keys navigate to fixture views. Wait for data that can arrive after navigation.
export function captureScenes(global: boolean) {
  const list = [
    ...(global ? [] : ["task-back"]),
    { wait: "task-preview-stacked-questions" },
  ];

  const menu = [...list, "menu-panel"];

  const projects = [
    ...menu,
    ...(global
      ? []
      : [
          "panel-all",
          { wait: "All conversations", absent: "panel-all" },
          "menu-panel",
        ]),
    "panel-projects",
  ];

  const removal = [
    ...projects,
    "menu-project-/demo/project",
    "project-/demo/project-remove",
    "toggle-remove-tasks",
    { wait: "toggle-discard-changes" },
  ];

  return {
    task: [
      ...(global ? ["task-preview-stacked-questions"] : []),
      { wait: "question-step-0" },
    ],
    list,
    chat: [{ wait: "plan", absent: "Loading messages…" }],
    changes: ["tab-changes", { wait: "file-added.txt", absent: "Loading…" }],
    settings: [
      ...menu,
      "panel-settings",
      { wait: "setting-task-worktree_branch_prefix" },
    ],
    checkout: [
      ...menu,
      "panel-advanced",
      "delegate-project",
      "delegate-project-group-/demo/mobile",
      { wait: "delegate-project-/demo/worktrees/d104/mobile" },
    ],
    projects: [
      ...projects,
      "disclosure-worktrees-/demo/mobile",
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
