import { z } from "zod";

import { attachmentsSchema } from "../../../../shared/attachments/model.ts";
import { maxPathLength } from "../../../../shared/filesystem/path-limit.ts";
import {
  conversation,
  MESSAGE_EVENTS,
} from "../../../../shared/tasks/conversation/messages.ts";
import { PARENT_SUPERVISION_PROTOCOL } from "../../../../shared/tasks/conversation/parent-protocol.ts";
import { WAITING_MESSAGE_LIMIT } from "../../../../shared/tasks/conversation/waiting-limit.ts";
import {
  budgetRaiseSchema,
  startSchema,
  type InputAuthority,
} from "../../../../shared/tasks/model.ts";
import { replyFrom, taskSummary } from "../../../../shared/tasks/task-list.ts";
import {
  autoRegisterChatProject,
  currentChatProject,
  sessionProject,
} from "../../../features/projects/chat-project.ts";
import {
  settingsReadOutputSchema,
  settingsUpdateOutputSchema,
  settingsUpdateSchema,
} from "../../../features/settings/settings-tool-schemas.ts";
import {
  MAX_MESSAGE_WAIT_SECONDS,
  pollMessages,
} from "../../../features/tasks/conversation/message-poll.ts";
import type { SendOptions } from "../../../features/tasks/runtime/send-requests.ts";
import {
  panelContextInput,
  resolvePanelContext,
} from "../../panel/panel-context.ts";
import {
  messageInput,
  queuedMessage,
  taskId,
  taskListInput,
  tool,
  type ToolContext,
} from "./definition.ts";

const startToolInput = startSchema
  .extend({
    attachments: attachmentsSchema,
    conversation_id: startSchema.shape.conversation_id.nullable(),
    provider: startSchema.shape.provider.optional(),
    worker_profile: startSchema.shape.worker_profile.unwrap().optional(),
    workspace_strategy: startSchema.shape.workspace_strategy
      .unwrap()
      .optional(),
    budget: startSchema.shape.budget
      .unwrap()
      .extend(budgetRaiseSchema.shape)
      .strict()
      .optional(),
  })
  // A misnamed field would otherwise start the task without it.
  .strict();

/** `start_task` input. A host that supplies the session's project makes the repository optional. */
const startInput = (session?: true) =>
  startToolInput.extend({
    repository: session
      ? startSchema.shape.repository
          .optional()
          .describe(
            "Absolute folder in the session project or a linked worktree. Subfolders select their containing project or checkout. Omit to use the session project.",
          )
      : startSchema.shape.repository,
  });

/** Both task entrypoints follow the requesting host's project rules. */
export async function startRepository(
  { c, owner, host }: ToolContext,
  directory?: string,
  repository?: string,
) {
  if (host?.sessionProject) return sessionProject(c, directory, repository);
  await autoRegisterChatProject(c, owner, directory, repository);

  return repository;
}

/** Both send tools report the same receipt. Each passes its authenticated sender. */
export async function sendMessage(
  { c, owner }: ToolContext,
  sender: InputAuthority,
  {
    task_id,
    message,
    ...options
  }: SendOptions & { task_id: string; message: string },
) {
  const { message_id, state, task } = await c.send(
    owner,
    task_id,
    message,
    sender,
    options,
  );

  return { message_id, state, status: task.status };
}

/** Tools the parent agent calls; the panel uses some of them too. */
export function agentTools(context: ToolContext) {
  const { c, owner, authority, host } = context;

  return {
    get_panel_context: tool({
      readOnly: true,
      conversation: "panel",
      description:
        "Resolve panel defaults for repository, revision and conversation from explicit arguments, host_directory or this conversation's latest task. task_id selects an owned task. null conversation_id means all conversations. Never registers a project or starts work. For a returned panel_project_candidate, ask the user to use Allow tasks here in the panel.",
      schema: panelContextInput,
      run: (a) => resolvePanelContext(c, owner, a, host?.sessionProject),
    }),
    list_projects: tool({
      readOnly: true,
      description:
        "List approved folders and linked worktrees without granting access. Pass an available checkout's repository to start_task. Skip missing folders. For linked worktrees, project names the main checkout, inherited means it supplies approval, and checkout_branch names the current branch when known. Only git: ready supports new worktrees. For an unapproved chat project, follow get_current_project's next_step.",
      schema: z.strictObject({}),
      run: () => c.projects?.listWithGit() ?? [],
    }),
    get_current_project: tool({
      readOnly: true,
      description:
        "Find the current chat's project from host directory metadata and report its Git state. The registered field indicates whether the project is approved, including through a parent folder or main checkout. If false, follow next_step. This tool never grants access.",
      schema: z.strictObject({}),
      run: (_, hostDirectory) =>
        currentChatProject(c, owner, hostDirectory, host?.sessionProject),
    }),
    get_settings: tool({
      readOnly: true,
      description:
        "Read the user's delegation defaults and budgets. The schema marks user-only groups with userOnly: true.",
      schema: z.strictObject({}),
      outputSchema: settingsReadOutputSchema,
      run: async () =>
        c.settings.read(owner, await c.availableWorkers(owner), host),
    }),
    update_settings: tool({
      description:
        "Change task and model defaults with a nested partial of get_settings values. Groups marked userOnly (profiles, approvals, projects and providers) need the user's settings panel. Omitted settings and existing tasks stay unchanged.",
      schema: settingsUpdateSchema(),
      outputSchema: settingsUpdateOutputSchema,
      run: (a) => c.settings.update(owner, a, authority, host),
    }),
    start_task: tool({
      openWorld: true,
      panel: true,
      conversation: "chat",
      description:
        "Start a background task from the user's full request in description. Use attachments for material the worker wouldn't find on its own. If the result has workspace_fallback, tell the user the task runs directly in the project folder without an isolated worktree. To show an existing task, open the panel with its task_id instead of starting another.",
      schema: startInput(host?.sessionProject),
      // Null opts out of host correlation; persisted tasks keep the optional string contract.
      run: async (a, hostDirectory) => {
        const repository = await startRepository(
          context,
          hostDirectory,
          a.repository,
        );

        return c.start(
          owner,
          { ...a, repository, conversation_id: a.conversation_id ?? undefined },
          authority,
          undefined,
          host,
        );
      },
    }),
    get_task: tool({
      readOnly: true,
      description:
        "Read a task's full state: status, turn (the number of turns started), pending input, draft (the message being written), pending steers not yet taken, queue (messages waiting for their own turn, and whether an interrupt paused it), plan (the worker's latest steps and their status, with stale when a later message reached the worker), branch for worktree tasks and an excerpt of the latest reply. Read the conversation with list_messages.",
      schema: taskId,
      run: (a) => {
        const t = c.store.get(a.task_id, owner);

        const draft = c.drafts.get(t.id);

        return {
          ...t,
          reply: replyFrom(c.store.latestEvent(t.id, "agent.reply")) ?? null,
          ...(draft ? { draft } : {}),
        };
      },
    }),
    list_tasks: tool({
      readOnly: true,
      conversation: "chat",
      description:
        "List your tasks as summaries, newest first, optionally filtered by conversation and repository. null conversation_id means all conversations. Each summary has the task's status, turn, the kind of any pending_input, error, queued message count, plan progress (done, total and the current step) and an excerpt of its latest reply. Read a task's full state with get_task and its conversation with list_messages.",
      schema: taskListInput,
      run: (a) => {
        const filters = {
          conversation: a.conversation_id || undefined,
          repository: a.repository || undefined,
          archived: a.archived,
        };

        return c.store
          .list(owner, filters)
          .map(({ task, reply, archivedAt }) =>
            taskSummary(task, reply, archivedAt),
          );
      },
    }),
    list_workers: tool({
      readOnly: true,
      description:
        "List installed providers with their profiles, capabilities, readiness, models and any managed policy limits. Pass the task's repository when known, so its project settings apply. An unapproved folder reads what applies outside any project. When readiness.ready is false, report readiness.message to the user instead of retrying. An explicitly requested blocked choice fails. A blocked saved permission can have a fallback. The worker enforces policy when it runs.",
      schema: z.strictObject({
        repository: z.string().optional(),
        catalog: z
          .enum(["read", "omit", "refresh"])
          .optional()
          .describe(
            "Use omit for readiness without models or policy, or refresh to retry model discovery now.",
          ),
      }),
      run: (a) => c.availableWorkers(owner, a.repository, a.catalog),
    }),
    interrupt_task: tool({
      description:
        "Stop the running turn and keep the session and workspace. Steers the turn hasn't taken move to the front of the queue, which stays paused until the next message. send_pending starts the next turn now with those steers.",
      schema: taskId.extend({ send_pending: z.boolean().default(false) }),
      run: (a) => c.interrupt(owner, a.task_id, a.send_pending),
    }),
    send_message: tool({
      description: `Send the worker a message. An idle task starts its next turn unless a retry, uncertain delivery or exhausted runtime budget holds its queue. Resolve the hold in the panel or raise the exhausted budget. New turns resume the session or start one with the conversation and recreate a removed worktree. While a turn runs, delivery decides how the message arrives. A task holds at most ${WAITING_MESSAGE_LIMIT} waiting messages, queued or pending steers, so further steers and queued messages fail until one is taken or removed. Returns message_id and state: started, pending_steer or queued. Read replies with list_messages.`,
      schema: messageInput,
      run: (a) => sendMessage(context, authority, a),
    }),
    remove_queued_message: tool({
      description:
        "Withdraw a message you queued before its turn starts. Messages the user queued stay.",
      schema: queuedMessage,
      run: (a) => c.removeQueued(owner, a.task_id, a.message_id, "parent"),
    }),
    submit_input: tool({
      description:
        "Answer pending_input using its request_id. If required_decider is user, direct the user to the panel's Approve or Deny buttons. Otherwise, answer questions directly. Decide permissions only within the user's authorized scope and when the worker's approval_decider is parent_agent.",
      schema: taskId.extend({
        request_id: z.string(),
        approved: z.boolean(),
        input: z.record(z.string(), z.unknown()).optional(),
        message: z.string().max(20000).optional(),
      }),
      run: (a) =>
        c.input(
          owner,
          a.task_id,
          a.request_id,
          a.approved,
          a.input,
          a.message,
          authority,
        ),
    }),
    list_messages: tool({
      readOnly: true,
      description: `Read a task's conversation after a cursor: the request, messages from you and the user, worker messages, each successful turn's reply (kind reply) and a line for each visual the worker showed the user in the panel (kind visual), with the path of its file, which you can read. Pass next_cursor back as after. With wait_seconds (at most ${MAX_MESSAGE_WAIT_SECONDS}), it waits for a new message, the end of the turn or an input request. A wait that times out includes draft, the message being written. Also returns status, turn, running, pending_input, queued_messages (the queued message count) and plan progress while the worker has a plan. A plan update alone doesn't end a wait. Read what a turn changed with get_changes(scope: "turn"). ${PARENT_SUPERVISION_PROTOCOL}`,
      schema: taskId.extend({
        after: z.number().int().nonnegative().default(0),
        wait_seconds: z
          .number()
          .min(0)
          .max(MAX_MESSAGE_WAIT_SECONDS)
          .default(0),
      }),
      run: async (a) => {
        const result = await pollMessages(
          c.store,
          c.drafts,
          c.visuals,
          owner,
          a.task_id,
          a.after,
          a.wait_seconds,
        );

        // The parent has now picked up the updates this read covered.
        c.pendingUpdates.clearRange(
          owner,
          a.task_id,
          a.after,
          result.next_cursor,
        );

        return result;
      },
    }),
    get_message: tool({
      readOnly: true,
      description:
        "Read one conversation message by task and message ID, independent of the polling cursor.",
      schema: taskId.extend({ message_id: z.string().min(1) }),
      run: (a) => {
        const task = c.store.get(a.task_id, owner);

        const message = conversation(
          task,
          c.store.conversationEvents(task.id, MESSAGE_EVENTS),
          (file) => c.visuals.path(task.id, file),
        ).find((m) => m.id === a.message_id);

        if (!message) throw new Error("Message not found");

        if (message.kind === "reply") {
          c.pendingUpdates.clear(owner, [message.event_id]);
        }

        return { message };
      },
    }),
    get_changes: tool({
      readOnly: true,
      description:
        "Read the worker's recorded edits for the whole task or the latest turn as a unified diff with per-file stats. Prefer this to the worker's own account of its changes. Every page lists every file. Pass next_cursor to read more diffs. Incomplete files have no diff, and unrecorded_commands means a command changed or, in a folder without Git, may have changed files without recorded edits. Inspect those files directly. Commits and worktree removal leave these diffs unchanged. Worktree commits are on task.branch.",
      schema: taskId.extend({
        scope: z.enum(["task", "turn"]).default("task"),
        cursor: z.string().max(300).optional(),
      }),
      run: (a) =>
        c.changes.changes(c.store.get(a.task_id, owner), a.scope, a.cursor),
    }),
    get_changed_file: tool({
      readOnly: true,
      description:
        "Read a changed file's current content on disk, including later edits by anyone. path must appear in the task or latest-turn changes. state is deleted for a missing file, unavailable for a removed workspace, or binary with its size for other binary files. Images are base64. Pass next_cursor for more content.",
      schema: taskId.extend({
        path: z.string().min(1).max(maxPathLength),
        cursor: z.string().max(300).optional(),
      }),
      run: (a) =>
        c.changes.changedFile(c.store.get(a.task_id, owner), a.path, a.cursor),
    }),
    list_events: tool({
      readOnly: true,
      description:
        "Read the full ordered execution log after an optional cursor: tool calls, worker messages and lifecycle events. For the conversation, use list_messages.",
      schema: taskId.extend({
        after: z.number().int().nonnegative().default(0),
      }),
      run: (a) => c.store.events(a.task_id, owner, a.after),
    }),
  };
}
