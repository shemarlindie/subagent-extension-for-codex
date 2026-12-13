// Keys navigate to fixture views. Wait for data that can arrive after navigation.
const list = ["task-back", { wait: "task-preview-stacked-questions" }];
const menu = [...list, "menu-panel"];

const projects = [
  ...menu,
  "panel-all",
  { wait: "All conversations", absent: "panel-all" },
  "menu-panel",
  "panel-projects",
];

const removal = [
  ...projects,
  "menu-project-/demo/project",
  "project-/demo/project-remove",
  "toggle-remove-tasks",
  { wait: "toggle-discard-changes" },
];

export const scenes = {
  task: [{ wait: "question-step-0" }],
  list,
  chat: [
    "task-back",
    "filter-active",
    "task-preview-plan",
    { wait: "plan", absent: "Loading messages…" },
  ],
  changes: [
    "task-back",
    "filter-completed",
    "task-preview-edit-log",
    "tab-changes",
    { wait: "file-added.txt", absent: "Loading…" },
  ],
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
