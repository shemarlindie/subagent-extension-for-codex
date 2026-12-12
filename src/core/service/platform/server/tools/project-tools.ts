import { z } from "zod";

import { maxPathLength } from "../../../../shared/filesystem/path-limit.ts";
import { folderDecision } from "../../../../shared/projects/folder-trust.ts";
import { browseProject } from "../../../features/projects/project-picker.ts";
import type { Control } from "../../../features/tasks/runtime/control.ts";
import {
  deletionConfirmation,
  missingRepositories,
  tool,
} from "./definition.ts";

const removal = z
  .strictObject({
    delete_tasks: z.boolean().default(false),
    delete_agent_task: z.boolean().default(false),
    confirmation: deletionConfirmation.optional(),
  })
  .refine(
    (a) => !a.delete_tasks || !!a.confirmation,
    "Review the task removal list before deleting project task data.",
  )
  .refine(
    (a) => a.delete_tasks || !a.delete_agent_task,
    "Provider sessions are removed only with project task data.",
  );

function projectManager(c: Control) {
  if (!c.projects) {
    throw new Error("Project management is unavailable in this service.");
  }

  return c.projects;
}

/** Resolve a registered project and provide a registration recheck for writes. */
async function trustTarget(c: Control, provider: string, path: string) {
  const projects = projectManager(c);
  const repository = await projects.resolve(path);
  const check = () => projects.assertRegisteredRepository(path, repository);
  check();
  const trust = c.providers.get(provider)?.folderTrust;
  if (!trust) throw new Error("Folder trust is unavailable for this worker.");

  return { repository, trust, check };
}

/** App-only tools for the user's registered projects. */
export function projectTools(c: Control, owner: string) {
  return {
    app_read_folder_trust: tool({
      description:
        "User interface only: read the registered project's native folder trust.",
      readOnly: true,
      schema: z.strictObject({
        provider: z.string(),
        repository: z.string().min(1).max(maxPathLength),
      }),
      run: async (a) => {
        const { trust, repository } = await trustTarget(
          c,
          a.provider,
          a.repository,
        );

        return trust.read(repository);
      },
    }),
    app_write_folder_trust: tool({
      description:
        "User interface only: update and verify the selected project's native folder trust.",
      schema: folderDecision.extend({ provider: z.string() }),
      run: async ({ provider, ...decision }) => {
        const { trust, check } = await trustTarget(
          c,
          provider,
          decision.repository,
        );

        return trust.write(decision, check);
      },
    }),
    app_trust_task_folder: tool({
      description:
        "User interface only: trust this task's registered project and enable its settings from the next turn.",
      schema: z.strictObject({
        task_id: z.string(),
      }),
      run: ({ task_id }) => c.trustTaskFolder(owner, task_id),
    }),
    app_register_project: tool({
      description:
        "User interface only: approve and persist a folder selected by the user, with or without Git. Does not approve its parent or nested repositories.",
      schema: z.strictObject({
        repository: z.string().min(1).max(maxPathLength),
      }),
      run: async (a) => {
        if (!c.projects) {
          throw new Error(
            "Project registration is unavailable in this service.",
          );
        }

        return c.projects.register(a.repository);
      },
    }),
    app_browse_project: tool({
      description:
        "User interface only: open a native folder picker on the local macOS service host. Returns a path or null on cancellation; never registers a project.",
      schema: z.strictObject({}),
      run: () => browseProject(),
    }),
    app_rename_project: tool({
      description:
        "User interface only: rename a registered project without changing its repository or tasks.",
      schema: z.strictObject({
        repository: z.string().min(1).max(maxPathLength),
        name: z.string().trim().min(1).max(200),
      }),
      run: (a) => projectManager(c).rename(a.repository, a.name),
    }),
    app_remove_missing_projects: tool({
      description:
        "User interface only: revoke approvals for reviewed folders that are still missing. With delete_tasks, delete the reviewed folders' tasks only if all folders are still missing. Keep worktrees and branches.",
      schema: removal.safeExtend({ repositories: missingRepositories }),
      run: (a) =>
        c.removeMissingProjects(
          owner,
          a.repositories,
          a.delete_tasks ? a.confirmation : undefined,
          a.delete_agent_task,
        ),
    }),
    app_remove_project: tool({
      description:
        "User interface only: remove a saved project approval. With delete_tasks, stop pending work and delete the reviewed tasks, including any isolated worktrees and branches marked for removal. Set discard_changes only if the user confirmed discarding the previewed edits. Project files stay intact.",
      schema: removal.safeExtend({
        discard_changes: z.boolean().default(false),
        repository: z.string().min(1).max(maxPathLength),
      }),
      run: (a) =>
        c.removeProject(
          owner,
          a.repository,
          a.delete_tasks,
          a.confirmation,
          a.delete_agent_task,
          a.discard_changes,
        ),
    }),
  };
}
