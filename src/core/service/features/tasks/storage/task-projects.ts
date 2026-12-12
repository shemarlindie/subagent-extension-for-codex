import { and, eq, isNull } from "drizzle-orm";

import type { Projects } from "../../projects/projects.ts";
import { linkedCheckout, missingCheckout } from "../../workspaces/checkout.ts";
import { tasks } from "./schema.ts";
import type { Store } from "./store.ts";

/**
 * Older rows have no project. Probe each surviving approved checkout once.
 * Leave missing paths unresolved so a later startup can retry a remounted drive.
 */
export async function fillTaskProjects(store: Store, projects: Projects) {
  const { orm } = store.database;

  const unknown = orm
    .selectDistinct({ repository: tasks.repository })
    .from(tasks)
    .where(isNull(tasks.project))
    .all();

  for (const { repository } of unknown) {
    if (await missingCheckout(repository)) continue;
    const approved = await projects.resolve(repository).catch(() => undefined);

    const linked =
      approved === repository ? await linkedCheckout(repository) : undefined;

    orm
      .update(tasks)
      .set({ project: linked?.project ?? repository })
      .where(and(isNull(tasks.project), eq(tasks.repository, repository)))
      .run();
  }
}
