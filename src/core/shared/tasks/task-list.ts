import { eventPayload } from "../events/payload.ts";
import type { Event } from "../events/types.ts";
import { currentActivityStatus } from "./activity/activity-status.ts";
import type { Draft } from "./conversation/drafts.ts";
import { replyExcerpt } from "./conversation/reply.ts";
import type { ReadState } from "./conversation/unread.ts";
import type { Task, TaskView } from "./model.ts";
import { planSummary } from "./plan.ts";
import type { ReadCompletedCursor } from "./read-completed-pages.ts";

/** Whether a task matches a task list search, which ignores case. */
export const matchesSearch = (
  task: {
    id: string;
    title?: string | null;
    description?: string | null;
    worker_profile?: string | null;
    repository?: string;
    checkout_branch?: string | null;
  },
  search: string,
) =>
  !search ||
  [
    task.title,
    task.description,
    task.worker_profile,
    task.id,
    task.repository,
    task.checkout_branch,
  ]
    .join(" ")
    .toLowerCase()
    .includes(search.toLowerCase());

/** The start of a task's latest reply, so a list can be scanned without opening each task. */
export type ReplyExcerpt = {
  turn: number;
  text: string;
  /** The reply's wrap-up recap. */
  recap?: string;
  /** The wrap-up's question. */
  ask?: string;
  /** The worker can't go on until the user answers its wrap-up. */
  blocked?: true;
};

/** What a parent agent needs to find a task and decide whether to read it. */
export type TaskSummary = Pick<
  Task,
  | "id"
  | "title"
  | "status"
  | "repository"
  | "conversation_id"
  | "worker_profile"
  | "turn"
  | "error"
  | "error_code"
> & {
  /** The kind of request waiting for an answer. */
  pending_input?: "question" | "permission";
  reply?: ReplyExcerpt;
  queued_messages: number;
  archived_at?: string;
  /** How far the worker's plan has got. */
  plan?: ReturnType<typeof planSummary>;
};

/** A task as the panel lists it. Chat reads the conversation through its own tool. */
export type PanelTask = TaskView & {
  live_activity?: ReturnType<typeof currentActivityStatus>;
  reply?: ReplyExcerpt;
  queued_messages?: number;
  /** The worker's unfinished message, as a fallback to streaming it. */
  draft?: Draft;
  /** The task has a reply, outcome or request the user hasn't read. */
  unread?: true;
  /** With `unread`, the newest event the user had read; Chat marks what follows as new. */
  read_through?: number;
  /** When the user archived the task; the panel lists it only under Archived. */
  archived_at?: string;
  /** The pinned task's place among the owner's pins, from 0 at the top. */
  pin_position?: number;
};

/** What the user has done with a listed task: read it, archived it or pinned it. */
export type PanelTaskMarks = {
  read?: ReadState;
  archivedAt?: string;
  pinPosition?: number;
};

/**
 * The panel's task list. `read_completed` counts, by project, the
 * completed tasks the user has read that it leaves out, and
 * `read_completed_matching` those that match a paged read's search. A paged
 * read returns each project's cursor in `read_completed_through`.
 */
export type PanelTaskList = {
  tasks: PanelTask[];
  read_completed?: Record<string, number>;
  read_completed_matching?: Record<string, number>;
  read_completed_through?: Record<string, ReadCompletedCursor>;
};

/** A latest `agent.reply` event as a listed task's excerpt. */
export function replyFrom(event?: Event): ReplyExcerpt | undefined {
  if (!event) return undefined;
  const reply = eventPayload(event, "agent.reply");
  if (!reply) return undefined;

  return {
    turn: reply.turn,
    text: replyExcerpt(reply.text),
    ...(reply.wrap_up ? { recap: reply.wrap_up.recap } : {}),
    ...(reply.wrap_up?.ask ? { ask: reply.wrap_up.ask } : {}),
    ...(reply.wrap_up?.blocked ? { blocked: true as const } : {}),
  };
}

/** A task's read fields: present only while the user has something unread in it. */
export function readFields(read?: ReadState) {
  return read?.unread
    ? { unread: true as const, read_through: read.through }
    : {};
}

/** A task as `list_tasks` returns it to a parent agent. */
export function taskSummary(
  task: Task,
  reply?: Event,
  archivedAt?: string,
): TaskSummary {
  const excerpt = replyFrom(reply);

  return {
    id: task.id,
    title: task.title,
    status: task.status,
    repository: task.repository,
    ...(task.conversation_id ? { conversation_id: task.conversation_id } : {}),
    worker_profile: task.worker_profile,
    turn: task.turn,
    ...(task.error ? { error: task.error } : {}),
    ...(task.error_code ? { error_code: task.error_code } : {}),
    ...(task.pending_input ? { pending_input: task.pending_input.kind } : {}),
    ...(excerpt ? { reply: excerpt } : {}),
    queued_messages: task.queue.length,
    ...(archivedAt ? { archived_at: archivedAt } : {}),
    ...(task.plan ? { plan: planSummary(task.plan) } : {}),
  };
}

/** Internal queue, recovery and deletion state omitted from every public task. */
export const privateTaskFields = {
  root_finished_at: undefined,
  session_deletion_version: undefined,
};

const panelOnlyOmissions = { ...privateTaskFields, context: undefined };

/** Activity summaries are derived for the list, never persisted as task state. */
export function panelTask(
  task: Task,
  events: Event[],
  reply?: Event,
  draft?: Draft,
  { read, archivedAt, pinPosition }: PanelTaskMarks = {},
): PanelTask {
  const excerpt = replyFrom(reply);

  return {
    ...task,
    ...panelOnlyOmissions,
    ...(task.status === "running"
      ? { live_activity: currentActivityStatus(events, task) }
      : {}),
    ...(excerpt ? { reply: excerpt } : {}),
    ...(draft ? { draft } : {}),
    ...readFields(read),
    ...(archivedAt ? { archived_at: archivedAt } : {}),
    ...(pinPosition === undefined ? {} : { pin_position: pinPosition }),
    queued_messages: task.queue.length,
  };
}
