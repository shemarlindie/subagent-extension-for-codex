import { randomUUID } from "node:crypto";

import type { FolderDecision } from "../../../../shared/projects/folder-trust.ts";
import type { ModelCatalog } from "../../../../shared/providers/model-provider.ts";
import { assertSelectedProviderOptions } from "../../../../shared/providers/options.ts";
import { REQUEST_ID } from "../../../../shared/tasks/conversation/messages.ts";
import {
  startSchema,
  type InputAuthority,
  type Task,
} from "../../../../shared/tasks/model.ts";
import { scalarText } from "../../../../shared/text.ts";
import { now } from "../../../../shared/time.ts";
import { projectRepository } from "../../projects/projects.ts";
import { FolderTrustRequired } from "../../providers/folder-trust.ts";
import type { SettingsHost } from "../../settings/settings.ts";
import { linkedCheckout } from "../../workspaces/checkout.ts";
import type { Control } from "./control.ts";
import { logStartLimited } from "./execution-logging.ts";
import { effortRequested } from "./policy-check.ts";
import type { ProjectGuard } from "./project-guard.ts";
import { resolveProjectWorkspace, resolveStart } from "./start-request.ts";

type StartContext = Pick<
  Control,
  | "store"
  | "settings"
  | "providers"
  | "projects"
  | "workspaces"
  | "attachments"
  | "taskData"
>;

export type StartArguments = [
  owner: string,
  input: unknown,
  authority?: InputAuthority,
  interaction?: true | FolderDecision,
  // The requesting host, whose saved provider is the default.
  host?: SettingsHost,
];

/**
 * The ready providers' models for the request's project, read only when the
 * request or its profile names a bare model ID whose provider they tell. A
 * folder that can't be resolved reads outside any project, and the start
 * reports its error later.
 */
async function modelCatalogs(
  c: StartContext,
  owner: string,
  input: unknown,
): Promise<ModelCatalog[]> {
  if (!c.settings.needsCatalogs(owner, input)) return [];
  const settings = c.settings.values(owner);

  const repository = await projectRepository(
    c,
    scalarText((input as { repository?: unknown }).repository),
  ).catch(() => undefined);

  return Promise.all(
    [...c.providers.values()].map(async (provider) => {
      const readiness = await provider.readiness?.(undefined, repository);

      const models =
        readiness?.ready === false
          ? undefined
          : await provider
              .models?.(settings, repository)
              .catch(() => undefined);

      return { provider: provider.id, models };
    }),
  );
}

/**
 * Saves a queued task for a start request, with its attachments. The guard
 * keeps a project removal that overlaps the start from missing the task.
 */
export async function startTask(
  c: StartContext,
  guard: ProjectGuard,
  ...[owner, input, authority = "user", interaction, host]: StartArguments
) {
  const catalogs = await modelCatalogs(c, owner, input);

  const parsed = startSchema.parse(
    c.settings.taskInput(owner, input, catalogs, host),
  );

  assertSelectedProviderOptions(parsed.provider, parsed.provider_options);
  const provider = c.providers.get(parsed.provider);
  if (!provider) throw new Error("Provider is not enabled");

  const project = (c.projects ?? c.workspaces).access(parsed.repository);

  // Readiness can use an approved project's environment. A missing CLI can still be diagnosed without one.
  const readiness = await provider.readiness?.(
    { retryFailed: true },
    (await project.catch(() => undefined))?.repository,
  );

  if (readiness?.ready === false) throw new Error(readiness.message);
  const access = await project;
  const { repository } = access;

  const {
    req: { attachments, ...req },
    limited,
  } = await resolveStart(
    provider,
    parsed,
    c.settings.values(owner),
    authority,
    {
      model: !!(input as { model?: unknown }).model,
      effort: effortRequested(input),
    },
    repository,
  );

  // Repository resolution can yield while the project is being deleted.
  return guard.start(access, async (check) => {
    const workspace = await resolveProjectWorkspace(
      repository,
      req,
      c.settings.values(owner),
      (input as { workspace_strategy?: unknown }).workspace_strategy ===
        "worktree",
    );

    const t: Task = {
      ...req,
      ...workspace,
      ...(await linkedCheckout(repository)),
      repository,
      id: `task_${randomUUID()}`,
      owner,
      created_by: authority,
      status: "queued",
      pending_steers: [],
      queue: [],
      created_at: now(),
      updated_at: now(),
      turn: 0,
      runtime_ms: 0,
    };

    if (interaction && (!c.projects || authority !== "user")) {
      throw new Error(
        "Folder trust decisions require the project management interface.",
      );
    }

    const prompt = await provider.folderTrust?.prepare(t, interaction, check);
    if (prompt) throw new FolderTrustRequired(prompt);

    try {
      const snapshots = await c.attachments.prepare(
        t.id,
        repository,
        attachments ?? [],
        REQUEST_ID,
      );

      c.store.transaction(() => {
        // In the transaction, so a CLI revocation can't land before the save.
        check();
        c.store.save(t);
        c.attachments.save(t.id, snapshots);
        c.store.event(t, "task.queued");
        if (limited) c.store.event(t, "agent.limited", limited);
      });
    } catch (error) {
      // The task isn't saved, so its whole folder goes.
      if (attachments?.length) await c.taskData.discard(t.id);
      throw error;
    }

    if (limited) logStartLimited(t, limited);

    return t;
  });
}
