import { z } from "zod";

import { stageFileSchema } from "../../../../shared/attachments/model.ts";
import { maxPathLength } from "../../../../shared/filesystem/path-limit.ts";
import type { SettingsValues } from "../../../../shared/settings/settings-schema.ts";
import { MAX_UPDATE_WAIT_MS } from "../../../../shared/tasks/conversation/drafts.ts";
import {
  READ_COMPLETED_PAGE_SIZE,
  readCompletedModes,
} from "../../../../shared/tasks/read-completed-pages.ts";
import { viewedImagePage } from "../../../features/attachments/viewed-image.ts";
import { workspaceFilePath } from "../../../features/changes/paths.ts";
import { chatRead } from "../../../features/tasks/conversation/chat-read.ts";
import { pendingUpdates } from "../../../features/tasks/conversation/parent-updates.ts";
import { waitForUpdates } from "../../../features/tasks/conversation/updates.ts";
import type { Control } from "../../../features/tasks/runtime/control.ts";
import { missingCheckout } from "../../../features/workspaces/checkout.ts";
import { panelTaskList } from "../../panel/panel-context.ts";
import { taskId, taskListInput, tool } from "./definition.ts";

/**
 * A host that shows one account, or else a selected task's worker account. The
 * task list shows the first account with limits.
 */
function planUsageFor(c: Control, settings: SettingsValues, selected?: string) {
  if (selected) return c.providers.get(selected)?.planUsage?.current(settings);

  let unavailable;

  for (const provider of c.providers.values()) {
    const usage = provider.planUsage?.current(settings);
    if (usage?.windows.length) return usage;
    unavailable ??= usage;
  }

  return unavailable;
}

/**
 * App-only reads the panel refreshes from: its task list, and the update
 * wait, which can return it with projects, Chat, Activity and pending updates
 * as one view.
 */
export function panelViewTools(
  c: Control,
  owner: string,
  planUsageProvider?: string,
) {
  const list = tool({
    readOnly: true,
    description: `User interface only: list task summaries newest first. Filter by project for a group, repository for one checkout or archive_root for a saved project's archive (null for other archived tasks). include adds tasks outside the filters. read_completed controls completed tasks the user has read, except pinned, included and newest tasks. none skips them, all returns them and page returns ${READ_COMPLETED_PAGE_SIZE} per project. Pass back read_completed_through cursors and use read_completed_page for the next page of one project. search matches titles, descriptions, worker profiles, IDs, checkout paths and launch branches. Results count omitted tasks by project in read_completed and omitted matches in read_completed_matching.`,
    schema: taskListInput.extend({
      project: z.string().min(1).max(maxPathLength).optional(),
      archive_root: z.string().min(1).max(maxPathLength).nullable().optional(),
      include: z.array(z.string()).max(10).optional(),
      read_completed: z.enum(readCompletedModes).default("none"),
      read_completed_through: z
        .record(
          z.string(),
          z.strictObject({ created_at: z.string(), key: z.number().int() }),
        )
        .optional(),
      read_completed_page: z.string().optional(),
      search: z.string().max(1000).optional(),
    }),
    run: (a) =>
      panelTaskList(
        c,
        owner,
        {
          conversation: a.conversation_id || undefined,
          repository: a.repository || undefined,
          project: a.project,
          archiveRoot: a.archive_root,
          archived: a.archived,
          include: a.include,
        },
        a.read_completed,
        {
          through: a.read_completed_through,
          page: a.read_completed_page,
          search: a.search,
        },
      ),
  });

  const cursor = taskId.extend({
    after: z.number().int().nonnegative().default(0),
  });

  const chat = cursor.extend({
    from: z.string().min(1).optional(),
    to: z.string().min(1).optional(),
    older: z.boolean().default(false),
    newer: z.boolean().default(false),
    latest: z.boolean().default(false),
  });

  const view = z.strictObject({
    list: list.schema,
    chat: chat.optional(),
    activity: cursor.optional(),
    pending: z.strictObject({ conversation_id: z.string().min(1) }).optional(),
  });

  /**
   * Read Git state and checkout availability first. Read the rest synchronously
   * so it matches the revision.
   */
  const readView = async (parts: z.output<typeof view>) => {
    const known = (await c.projects?.listWithGit()) ?? [];
    const { chat, activity, pending } = parts;
    // A linked checkout can disappear from the project list while its task stays open.
    const repository = chat && c.store.find(chat.task_id, owner)?.repository;
    const missing = repository && (await missingCheckout(repository));

    return () => {
      const read = c.store.reads.measure("view", (work) => {
        // A selected task that is gone or not the owner's has no details.
        const chatTask = chat && c.store.find(chat.task_id, owner);

        const activityTask =
          activity &&
          (activity.task_id === chat?.task_id
            ? chatTask
            : c.store.find(activity.task_id, owner));

        const settings = c.settings.values(owner);

        // Hidden, it stays unread so views don't start reads.
        const planUsage =
          settings.panel.plan_usage_meter &&
          planUsageFor(
            c,
            settings,
            planUsageProvider ?? chatTask?.provider ?? activityTask?.provider,
          );

        const read = {
          settings: settings.panel,
          auto_register_chat: settings.projects.auto_register_chat,
          ...(planUsage && { plan_usage: planUsage }),
          projects: c.projects?.withKnownGit(known) ?? [],
          list: list.run(parts.list),
          ...(chat &&
            chatTask && {
              chat: {
                ...chatRead(c.store, c.attachments, chatTask, chat),
                ...(missing && { missing: true }),
              },
            }),
          ...(activity &&
            activityTask && {
              activity: c.activity.page(activityTask, activity.after),
            }),
          ...(pending && {
            pending: {
              tasks: pendingUpdates(
                c.store,
                c.pendingUpdates,
                (t) => c.parentMayAnswer(t),
                owner,
                pending.conversation_id,
              ),
            },
          }),
        };

        work.rows = read.list.tasks.length;

        return { ...read, ...(c.draining && { updating: true }) };
      });

      // The panel logs the size with the view's delivery time.
      return {
        ...read,
        json_bytes: Buffer.byteLength(JSON.stringify(read)),
        built_at: Date.now(),
      };
    };
  };

  return {
    app_list_tasks: list,
    app_get_attachment: tool({
      readOnly: true,
      description:
        "User interface only: a page of a task's attachment, by the id of the message it came with and its position in that message, with the attachment's metadata. state is unavailable when its stored file is missing, too large or not UTF-8 text. Pass next_cursor for more content.",
      schema: taskId.extend({
        message_id: z.string().min(1).max(200),
        position: z.number().int().positive(),
        cursor: z.string().max(100).optional(),
      }),
      run: (a) =>
        c.attachments.page(
          c.store.get(a.task_id, owner).id,
          a.message_id,
          a.position,
          a.cursor,
        ),
    }),
    app_get_attachment_path: tool({
      readOnly: true,
      description:
        "User interface only: { path }, the absolute path of a task's stored attachment, by the id of the message it came with and its position in that message, for the host to open. Fails when the stored file is missing.",
      schema: taskId.extend({
        message_id: z.string().min(1).max(200),
        position: z.number().int().positive(),
      }),
      run: (a) => ({
        path: c.attachments.filePath(
          c.store.get(a.task_id, owner).id,
          a.message_id,
          a.position,
        ),
      }),
    }),
    app_get_visual: tool({
      readOnly: true,
      description:
        "User interface only: a page of a visual the worker showed, by the file its version recorded: UTF-8 text for HTML and SVG, base64 for PNG and JPEG. Pass next_cursor for more content. Fails when the task recorded no such file, or the file is missing or changed.",
      schema: taskId.extend({
        file: z.string().min(1).max(100),
        cursor: z.string().max(100).optional(),
      }),
      run: (a) =>
        c.visuals.page(c.store.get(a.task_id, owner).id, a.file, a.cursor),
    }),
    app_get_viewed_image: tool({
      readOnly: true,
      description:
        "User interface only: a base64 page of an image the task's worker viewed, as it is on disk now, by the path its event recorded. state is unavailable when the file is missing. Pass next_cursor for more content. Fails when the worker didn't view that path, or the file is too large or not an image.",
      schema: taskId.extend({
        path: z.string().min(1).max(maxPathLength),
        cursor: z.string().max(100).optional(),
      }),
      run: (a) =>
        viewedImagePage(
          c.store,
          c.store.get(a.task_id, owner).id,
          a.path,
          a.cursor,
        ),
    }),
    app_get_task_file_path: tool({
      readOnly: true,
      description:
        "User interface only: { path }, the absolute path of a file in a task's workspace, for the host to open. path is relative to the workspace or absolute.",
      schema: taskId.extend({ path: z.string().min(1).max(maxPathLength) }),
      run: async (a) => ({
        path: await workspaceFilePath(
          c.store.get(a.task_id, owner).workspace,
          a.path,
        ),
      }),
    }),
    app_stage_file: tool({
      description:
        'User interface only: writes a draft file the user wants to open before sending it, and returns { id, path }: its content hash and absolute path. A send can pass { source: "upload", name, summary, staged: id } in place of its data while the copy exists. A copy not staged again for a day can be removed.',
      schema: stageFileSchema,
      run: (a) => c.attachments.staged.stage(a.name, a.data),
    }),
    app_refresh_plan_usage: tool({
      readOnly: true,
      description:
        "User interface only: refreshes account usage at most once every 10 seconds. Refreshing stale or unavailable Codex quota during this interval waits for the next allowed read. The new value arrives with the next app_wait_for_updates view.",
      schema: z.strictObject({ provider: z.string().optional() }),
      run: async ({ provider }) => {
        const settings = c.settings.values(owner);

        const workers = provider
          ? [c.providers.get(provider)]
          : [...c.providers.values()];

        await Promise.all(
          workers.map(async (worker) =>
            worker?.planUsage?.refreshNow(settings),
          ),
        );

        return {};
      },
    }),
    app_wait_for_updates: tool({
      readOnly: true,
      description: `User interface only: waits for something the panel should show. It returns the owner's current revision as soon as it differs from after, and with a draft target, as soon as that task's draft grows past after_length, becomes another message or clears; otherwise after wait_ms (at most ${MAX_UPDATE_WAIT_MS}). A wait with replaces ends the owner's wait whose wait_id it names at once, or that wait as soon as it arrives within 30 seconds. Without after, or with wait_ms 0, it returns at once, so it also reads a draft. A revision is boot:count, and the count only grows within a boot. With previews, it returns the conversation’s unarchived task previews and their hash when previews.hash is missing or the previews have changed since after. With view, it also returns view as of the returned revision, with built_at in epoch milliseconds and json_bytes, the UTF-8 size of its other fields as JSON. Its settings are the owner's panel settings, values.panel in get_settings. plan_usage, present when the plan_usage_meter panel setting is on and a provider reported its account usage, contains { provider, plan, windows: [{ id, label, utilization as a fraction, resetsAt in Unix seconds }], read_at when last read successfully in epoch milliseconds, stale when a refresh failed }. An empty windows list means quota is unavailable. Its projects are as list_projects returns them, and its list takes app_list_tasks arguments and returns that shape. chat { items, earlier, older, next_cursor } is a task's Chat after a cursor: its messages, an outcome row for each turn's end, and notes for a new session, a recreated worktree and compaction. Cursor 0 returns the latest page from the start of a turn, reaching back to an unread task's first unread item. With from, the panel's first item, a read returns only items from its turn on, and older adds the page before it as earlier. older in the result means earlier items remain. Messages carry their attachments. An item read again replaces the earlier one with its id. activity { events, dropped } holds a task's newest Activity events after a cursor, with a tally of the older events outside the window. pending { tasks } lists the worker updates Codex hasn't seen in a conversation, grouped by task and newest first: turn replies, failures, budget stops and requests Codex may answer, leaving out archived tasks. updating is true while a newer service waits for running turns to end before it takes over. The wait leaves view out when only the draft changed, and leaves out chat and activity for a task the owner doesn't have.`,
      schema: z.strictObject({
        after: z.string().max(200).optional(),
        previews: z
          .strictObject({
            conversation_id: z.string().min(1).max(256),
            hash: z.string().max(64).optional(),
          })
          .optional(),
        draft: taskId
          .extend({
            message_id: z.string().max(200).optional(),
            after_length: z.number().int().nonnegative().default(0),
          })
          .optional(),
        wait_ms: z.number().int().min(0).max(MAX_UPDATE_WAIT_MS).default(0),
        wait_id: z.string().max(200).optional(),
        replaces: z.string().max(200).optional(),
        view: view.optional(),
      }),
      run: ({ view: parts, ...a }) =>
        waitForUpdates(
          c.store,
          c.drafts,
          c.updateWaits,
          owner,
          a,
          parts && (() => readView(parts)),
        ),
    }),
  };
}
