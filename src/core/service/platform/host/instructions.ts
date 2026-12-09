/**
 * The delegation workflow every host's MCP servers give the parent agent,
 * opening with what the host delegates to by default.
 */
export function serverInstructions(panelTool: string, summary: string) {
  return `${summary}
1. Resolve the repository with get_current_project or list_projects and pass it to start_task as an explicit absolute path. Never guess a path. Tool arguments never grant access. For an unregistered project, follow next_step.
2. Call list_workers with the repository when known. If a provider is not ready, report readiness.message to the user instead of retrying. Use the reviewer profile for review requests.
3. Call start_task with the user's full request in description. Leave out provider unless the user names one, so the user's default applies. Tasks use the current checkout by default, including uncommitted changes. Use workspace_strategy worktree for isolated or parallel edits from a committed revision, only on a project whose git is ready.
4. Supervise with list_messages as its description explains. Read what the worker changed with get_changes, never from its own reply.
5. A finished task stays open. Continue it with send_message. Reopen its panel with ${panelTool}(task_id), never another start_task.`;
}
