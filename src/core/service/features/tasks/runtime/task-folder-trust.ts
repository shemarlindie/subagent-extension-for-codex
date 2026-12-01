import type { Task } from "../../../../shared/tasks/model.ts";
import type { Control } from "./control.ts";
import type { ProjectGuard } from "./project-guard.ts";

/** Verify the native choice, then grant it to the next turn of the live task. */
export async function trustTaskFolder(
  c: Pick<Control, "projects" | "store" | "providers" | "settings">,
  guard: ProjectGuard,
  currentTask: () => Task,
) {
  const task = currentTask();
  const projects = c.projects;
  const trust = c.providers.get(task.provider)?.folderTrust;
  if (!projects || !trust) throw new Error("Folder trust is unavailable.");
  const repository = await projects.resolve(task.repository);

  if (repository !== task.repository) {
    throw new Error("The project folder changed.");
  }

  return guard.start(repository, projects, async (checkProject) => {
    const check = () => {
      checkProject();
      projects.assertRegisteredRepository(repository);
      const current = currentTask();

      if (
        !current.folder_trust_pending ||
        !current.workspace ||
        current.workspace_removed
      ) {
        throw new Error("This task has no pending folder trust decision.");
      }

      const options = trust.trustedOptions(
        current,
        c.settings.values(task.owner).providers[current.provider],
      );

      return { current, options };
    };

    const { current } = check();
    const workspace = current.workspace;
    const result = await trust.trustTask(current, check);
    if (result.error) return result;

    c.store.transaction(() => {
      const { current: live, options } = check();

      if (live.workspace !== workspace) {
        throw new Error("The task workspace changed. Retry the trust check.");
      }

      const saved = { ...live, provider_options: options };
      delete saved.folder_trust_pending;

      c.store.database.afterCommit(() => {
        live.updated_at = saved.updated_at;
        live.provider_options = options;
        delete live.folder_trust_pending;
      });

      c.store.save(saved);
      c.store.event(saved, "task.folder_trusted");
    });

    return result;
  });
}
