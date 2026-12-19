import { z } from "zod";

import { maxPathLength } from "../../../shared/filesystem/path-limit.ts";
import type { PanelOutput } from "../../../shared/panel/panel-contract.ts";
import type { Task } from "../../../shared/tasks/model.ts";
import type {
  ReadCompletedMode,
  ReadCompletedPaging,
} from "../../../shared/tasks/read-completed-pages.ts";
import {
  panelTask,
  type PanelTaskList,
} from "../../../shared/tasks/task-list.ts";
import { projectRepository } from "../../features/projects/projects.ts";
import type { Control } from "../../features/tasks/runtime/control.ts";
import type { TaskFilters } from "../../features/tasks/storage/task-rows.ts";
import { linkedCheckout } from "../../features/workspaces/checkout.ts";
import {
  hostProjectCandidate,
  isGitRoot,
  withHostRepository,
} from "./host-context.ts";

export const panelContextInput = z.strictObject({
  conversation_id: z.string().min(1).max(256).nullable().optional(),
  repository: z.string().min(1).optional(),
  revision: z.string().min(1).optional(),
  task_id: z.string().optional(),
  host_directory: z
    .string()
    .max(maxPathLength)
    .optional()
    .describe(
      "Optional local directory hint as a file URI. The service checks existing approvals. The hint never grants access.",
    ),
});

export type PanelContextInput = z.infer<typeof panelContextInput>;

export function taskPanelContext(task: Task) {
  return {
    panel_scope: {
      conversation_id: task.conversation_id ?? null,
      repository: task.repository,
      ...(task.project && { project: task.project }),
      revision: task.revision,
    },
    panel_selection: { task_id: task.id, tab: "chat" },
  } satisfies PanelOutput;
}

/** Correlation and defaults only. Registry and task ownership remain authoritative. */
export async function resolvePanelContext(
  c: Control,
  owner: string,
  args: PanelContextInput,
  session = false,
) {
  args = await withHostRepository(c, args, session);
  const target = args.task_id ? c.store.get(args.task_id, owner) : undefined;

  if (
    target &&
    args.conversation_id != null &&
    target.conversation_id !== args.conversation_id
  ) {
    throw new Error("Task belongs to a different conversation");
  }

  const conversationId =
    args.conversation_id === null
      ? null
      : (args.conversation_id ?? target?.conversation_id ?? null);

  const latest = conversationId
    ? c.store.latestInConversation(owner, conversationId)
    : undefined;

  const source = target ?? latest;
  let repository = args.repository ?? source?.repository;

  if (repository) {
    try {
      repository = await projectRepository(c, repository);
    } catch (error) {
      if (args.repository || target) throw error;
      // History is a default, not a requirement to keep an old checkout alive.
      repository = undefined;
    }
  }

  if (target && repository !== target.repository) {
    throw new Error("Task belongs to a different repository");
  }

  if (target && args.revision && args.revision !== target.revision) {
    throw new Error("Task uses a different revision");
  }

  let project = target?.project;

  if (!target && repository) {
    project = (await linkedCheckout(repository)).project;
  }

  const candidate =
    !args.repository && !target && args.conversation_id !== null
      ? await hostProjectCandidate(c, args.host_directory, session)
      : undefined;

  return {
    ...(candidate && candidate.repository !== repository
      ? {
          panel_project_candidate: {
            ...candidate,
            // New task may offer it; starting that task adds it with the user's choice.
            auto_register:
              session ||
              (isGitRoot(candidate) &&
                !!c.projects &&
                c.settings.values(owner).projects.auto_register_chat),
          },
        }
      : {}),
    panel_scope: {
      conversation_id: conversationId,
      ...(repository
        ? {
            repository,
            ...(project && { project }),
            revision:
              args.revision ??
              (source?.repository === repository ? source.revision : "HEAD"),
          }
        : {}),
    },
    ...(target
      ? {
          panel_selection: {
            task_id: target.id,
            tab: "chat",
          },
        }
      : {}),
  } satisfies PanelOutput;
}

/**
 * The panel's task list, as its opening data and `app_list_tasks` carry it.
 * `mode` says how it takes completed tasks the user has read, other than
 * those `filters` includes and the newest task: `"none"` leaves them out,
 * `"all"` lists them and `"page"` pages them by `paging`, as `taskListRows`
 * describes. Pinned tasks and ones blocked on the user always list.
 */
export function panelTaskList(
  c: Control,
  owner: string,
  { include, ...filters }: TaskFilters,
  mode: ReadCompletedMode,
  paging: ReadCompletedPaging = {},
): PanelTaskList {
  if (mode === "all") {
    return { tasks: panelTasks(c, owner, { ...filters, include }) };
  }

  const { ids, ...counts } = c.store.taskList(
    owner,
    filters,
    include,
    mode === "page" ? paging : undefined,
  );

  return { tasks: panelTasks(c, owner, { ids }), ...counts };
}

/**
 * The tasks the panel lists. The opening data has them so a reload can place
 * Chat's "New" divider without waiting for the list fetch.
 */
export function panelTasks(c: Control, owner: string, filters: TaskFilters) {
  return c.store
    .list(owner, filters, true)
    .map(({ task, reply, read, archivedAt, pinPosition }) =>
      panelTask(
        task,
        task.status === "running" ? c.store.recentEvents(task.id, owner) : [],
        reply,
        c.drafts.get(task.id),
        { read, archivedAt, pinPosition },
      ),
    );
}
