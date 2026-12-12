export type ProjectRemoval = {
  deleteTasks: boolean;
  deleteAgentTasks?: boolean;
  discardChanges?: boolean;
  confirmation?: string;
  missing?: boolean;
};

type ProjectMutationClient = {
  tool<T>(name: string, args: Record<string, unknown>): Promise<T>;
};

function removalArgs({
  deleteTasks,
  deleteAgentTasks = false,
  confirmation,
}: ProjectRemoval) {
  return {
    delete_tasks: deleteTasks,
    ...(deleteTasks && { confirmation, delete_agent_task: deleteAgentTasks }),
  };
}

/** A folder that came back keeps its approval, including when removed from its own row. */
export async function removeMissingProjects(
  client: ProjectMutationClient,
  repositories: string[],
  removal: ProjectRemoval,
) {
  const { removed } = await client.tool<{ removed: string[] }>(
    "app_remove_missing_projects",
    { repositories, ...removalArgs(removal) },
  );

  if (!removed.length) {
    throw new Error(
      "The project list changed. Close this dialog and review it again.",
    );
  }
}

/** Keeps reviewed removal arguments separate from rename arguments. */
export async function mutateProject(
  client: ProjectMutationClient,
  repository: string,
  name: string | undefined,
  removal: ProjectRemoval,
): Promise<{ name?: string }> {
  if (name !== undefined) {
    return client.tool("app_rename_project", { repository, name });
  }

  if (removal.missing) {
    await removeMissingProjects(client, [repository], removal);
  } else {
    await client.tool("app_remove_project", {
      repository,
      ...(removal.discardChanges && { discard_changes: true }),
      ...removalArgs(removal),
    });
  }

  return {};
}
