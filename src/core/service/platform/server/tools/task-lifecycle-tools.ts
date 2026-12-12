import { z } from "zod";

import { maxPathLength } from "../../../../shared/filesystem/path-limit.ts";
import type { Control } from "../../../features/tasks/runtime/control.ts";
import { setTasksArchived } from "../../../features/tasks/runtime/task-archive.ts";
import {
  deleteTaskBranch,
  removeTaskWorktree,
} from "../../../features/tasks/runtime/task-worktree.ts";
import {
  deletionConfirmation,
  missingRepositories,
  taskId,
  tool,
} from "./definition.ts";

const taskIds = z.array(z.string()).min(1).max(1000);

/**
 * App-only tools for how the user keeps tasks: titles, read state, archive,
 * pins, deletion and worktree cleanup.
 */
export function taskLifecycleTools(c: Control, owner: string) {
  return {
    app_remove_worktree: tool({
      destructive: true,
      description:
        "User interface only: remove a stopped worktree task's worktree and keep its branch. After an execution crash, confirm crash_turn first. Discarding changes then requires force and the returned changes_version.",
      schema: taskId.extend({
        force: z.boolean().default(false),
        crash_turn: z.number().int().positive().optional(),
        changes_version: z.string().max(64).optional(),
      }),
      run: (a) =>
        removeTaskWorktree(
          c,
          owner,
          a.task_id,
          a.force,
          a.crash_turn,
          a.changes_version,
        ),
    }),
    app_rename_task: tool({
      description: "User interface only: change a task's display title.",
      schema: taskId.extend({ title: z.string().trim().min(1).max(200) }),
      run: (a) => c.rename(owner, a.task_id, a.title),
    }),
    app_set_task_read: tool({
      description:
        "User interface only: record whether the user has read a task's replies, outcomes and requests. read true records them read through event through, the newest event the panel has shown, or through the task's newest event without it. read false marks the task unread until the user next sees it. Returns whether the task is still unread, and through, the newest event the user has read.",
      schema: taskId.extend({
        read: z.boolean(),
        through: z.number().int().nonnegative().optional(),
      }),
      run: (a) => {
        const t = c.store.get(a.task_id, owner);

        if (a.read) c.store.markRead(t, a.through);
        else c.store.markUnread(t);

        return c.store.readState(t.id);
      },
    }),
    app_mark_task_unread_from: tool({
      description:
        "User interface only: mark a task unread from event event_id on, so the replies, outcomes and requests from that event are new while earlier events stay read. Returns whether the task is still unread, and through, the newest event the user has read.",
      schema: taskId.extend({ event_id: z.number().int().positive() }),
      run: (a) => {
        const t = c.store.get(a.task_id, owner);

        c.store.markUnreadFrom(t, a.event_id);

        return c.store.readState(t.id);
      },
    }),
    app_mark_tasks_read: tool({
      description:
        "User interface only: record that the user has read every reply, outcome and request of these tasks so far.",
      schema: z.strictObject({
        task_ids: taskIds,
      }),
      run: (a) => {
        const marked = a.task_ids.map((id) => c.store.get(id, owner));

        c.store.transaction(() => {
          for (const t of marked) c.store.markRead(t);
        });

        return { task_ids: marked.map((t) => t.id) };
      },
    }),
    app_set_tasks_archived: tool({
      description:
        "User interface only: archive or unarchive tasks. Archived tasks leave the panel's task lists until unarchived or sent a message. Archiving skips tasks that haven't stopped or that have a pending request or queued messages, unless stop is true: then it first stops their turns and discards their waiting messages. An hour after archiving, the service removes archived tasks' worktrees that have no uncommitted changes, keeping their branches. Returns task_ids, the tasks changed, and skipped.",
      schema: z.strictObject({
        task_ids: taskIds,
        archived: z.boolean(),
        stop: z.boolean().default(false),
      }),
      run: async (a) => {
        if (a.archived && a.stop) await c.stopTasks(owner, a.task_ids);

        return setTasksArchived(c, owner, a.task_ids, a.archived).result;
      },
    }),
    app_set_task_pins: tool({
      description:
        "User interface only: pin, move or unpin tasks in the panel's Pinned group, applying each change in turn. pinned: true pins the task or moves it just before the pinned task named by before, or last without one. pinned: false unpins it. Pinning skips archived tasks. Returns task_ids, the tasks changed, and skipped.",
      schema: z.strictObject({
        pins: z
          .array(
            z.strictObject({
              task_id: z.string(),
              pinned: z.boolean(),
              before: z.string().optional(),
            }),
          )
          .min(1)
          .max(1000),
      }),
      run: (a) => c.pins.setPins(owner, a.pins),
    }),
    app_preview_task_deletion: tool({
      readOnly: true,
      description:
        "User interface only: list the exact task records, worktrees, branches and optional provider sessions selected for deletion, including whole-tree consent for native session trees. Returns a confirmation tied to those resources. Show the resources to the user before app_delete_tasks.",
      // Keep an object root so the MCP SDK preserves the tool's input metadata.
      schema: z
        .strictObject({
          task_ids: taskIds.optional(),
          missing: missingRepositories.optional(),
          repository: z.string().min(1).max(maxPathLength).optional(),
          delete_agent_task: z.boolean().default(false),
        })
        .refine(
          (a) =>
            [a.task_ids, a.repository, a.missing].filter(Boolean).length === 1,
          "Choose task IDs, a project or missing folders.",
        ),
      run: (a) =>
        c.taskDeletionPreview(
          owner,
          a.task_ids ?? [],
          a.delete_agent_task,
          a.missing ? { missing: a.missing } : a.repository,
        ),
    }),
    app_delete_tasks: tool({
      destructive: true,
      description:
        "User interface only: delete the reviewed resources. Pass the confirmation from app_preview_task_deletion with the same task IDs and delete_agent_task choice. It first stops the tasks' turns and discards their waiting messages. Refresh the preview if resources change. This can't be undone.",
      schema: z.strictObject({
        task_ids: taskIds,
        delete_agent_task: z.boolean().default(false),
        confirmation: deletionConfirmation,
      }),
      run: (a) =>
        c.delete(owner, a.task_ids, a.delete_agent_task, a.confirmation),
    }),
    app_delete_branch: tool({
      destructive: true,
      description:
        "User interface only: delete a stopped worktree task's local branch once its worktree is removed. Remote branches are not changed.",
      schema: taskId,
      run: (a) => deleteTaskBranch(c, owner, a.task_id),
    }),
  };
}
