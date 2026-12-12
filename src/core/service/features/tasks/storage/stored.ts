import { and, eq, type Column, type GetColumnData } from "drizzle-orm";
import { createSelectSchema } from "drizzle-orm/zod";
import { z } from "zod";

import { decodedEvent } from "../../../../shared/events/decode.ts";
import type { EventEnvelope } from "../../../../shared/events/event-contract.ts";
import {
  approvalDeciderSchema,
  approvalModeSchema,
  providerOptionsSchema,
  roles,
  statuses,
  type Task,
} from "../../../../shared/tasks/model.ts";
import { turnStateSchema } from "../../../../shared/tasks/turn-state.ts";
import {
  checkStored,
  decodeStored,
} from "../../../platform/database/decode.ts";
import {
  events,
  tasks,
  taskSessions,
  taskTurns,
  taskWorkspaces,
} from "./schema.ts";

const eventRowSchema = createSelectSchema(events).omit({
  task_key: true,
  response_ref: true,
  original_response: true,
  chat: true,
});

const eventDataSchema = z.record(z.string(), z.unknown());

// Stored records are checked for the fields that ownership, scheduling and
// the queue depend on. Other fields, such as provider state, pass through
// unchanged, and nothing is defaulted.

const sender = z.enum(["user", "parent"]);

const storedTaskSchema = z.looseObject({
  id: z.string().min(1),
  owner: z.string().min(1),
  title: z.string(),
  description: z.string(),
  provider: z.string(),
  provider_options: providerOptionsSchema.optional(),
  approval_mode: approvalModeSchema.optional(),
  worker_profile: z.enum(roles),
  repository: z.string(),
  project: z.string().nullable().optional(),
  checkout_branch: z.string().optional(),
  revision: z.string(),
  workspace_strategy: z.enum(["worktree", "current_repo"]),
  no_git: z.literal(true).optional(),
  workspace_fallback: z.enum(["no_git", "no_commits"]).optional(),
  context: z.array(z.string()).optional(),
  budget: z.looseObject({
    max_runtime_minutes: z.number().nullable(),
    max_cost_usd: z.number().nullable(),
    max_tokens: z.number().optional(),
  }),
  created_by: sender,
  status: z.enum(statuses),
  error_code: z.string().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  pending_input: z
    .looseObject({
      id: z.string(),
      tool: z.string(),
      kind: z.enum(["question", "permission"]),
      required_decider: approvalDeciderSchema.optional(),
      input: z.record(z.string(), z.unknown()),
    })
    .optional(),
  ...turnStateSchema.shape,
});

/** The columns that `decodeTask` converts into fields. */
const convertedColumns = {
  body: tasks.body,
  budget_raised_cost: taskTurns.budget_raised_cost,
  budget_raised_runtime: taskTurns.budget_raised_runtime,
  removed_at: taskWorkspaces.removed_at,
  branch_deleted_at: taskWorkspaces.branch_deleted_at,
};

/** The other columns, by the task field each holds. */
const fieldColumns = {
  id: tasks.id,
  owner: tasks.owner,
  status: tasks.status,
  created_at: tasks.created_at,
  conversation_id: tasks.conversation_id,
  repository: tasks.repository,
  project: tasks.project,
  created_by: tasks.created_by,
  provider: tasks.provider,
  model: tasks.model,
  waiting_reason: tasks.waiting_reason,
  runtime_ms: tasks.runtime_ms,
  cost_usd: tasks.cost_usd,
  error: tasks.error,
  error_code: tasks.error_code,
  visuals: tasks.visuals,
  turn: tasks.current_turn,
  queue_paused: tasks.queue_paused,
  retry_pending: tasks.retry_pending,
  run_started_at: taskTurns.started_at,
  plan: taskTurns.plan,
  root_finished_at: taskTurns.root_finished_at,
  workspace_strategy: taskWorkspaces.strategy,
  workspace: taskWorkspaces.path,
  branch: taskWorkspaces.branch,
  base_commit: taskWorkspaces.base_commit,
  no_git: taskWorkspaces.no_git,
  workspace_fallback: taskWorkspaces.fallback,
  session_id: taskSessions.session_id,
  session_owner: taskSessions.owner,
  session_state_ref: taskSessions.state_ref,
  session_cost_usd: taskSessions.cost_usd,
  session_deletion_version: taskSessions.deletion_version,
  folder_trust_pending: taskSessions.folder_trust_pending,
} satisfies { [K in keyof Task]?: Column };

/**
 * The columns that make up a task. Reads join its turn with `currentTurn`,
 * and its workspace and session by task.
 */
export const taskColumns = { ...fieldColumns, ...convertedColumns };

/** The join condition for a task's current turn, which a new task lacks. */
export const currentTurn = and(
  eq(taskTurns.task_key, tasks.key),
  eq(taskTurns.turn, tasks.current_turn),
);

/** A task read through `taskColumns`. Joined columns are null without a row. */
type StoredTask = {
  [K in keyof typeof taskColumns]: GetColumnData<
    (typeof taskColumns)[K]
  > | null;
} & Pick<typeof tasks.$inferSelect, "id" | "body">;

/** What a task holds in other tables: its waiting messages and open request. */
export type TaskParts = Pick<
  Task,
  "queue" | "pending_steers" | "pending_input"
>;

/** The task fields that are stored outside the body. */
const storedApart = new Set<string>([
  ...Object.keys(fieldColumns),
  "workspace_removed",
  "branch_deleted",
  "budget_raised_for_turn",
  "queue",
  "pending_steers",
  "pending_input",
]);

/** A task's own row, with the fields stored nowhere else as the body. */
export const encodeTask = (t: Task) =>
  ({
    id: t.id,
    owner: t.owner,
    status: t.status,
    created_at: t.created_at,
    conversation_id: t.conversation_id ?? null,
    repository: t.repository,
    project: t.project === undefined ? t.repository : t.project,
    created_by: t.created_by,
    provider: t.provider,
    model: t.model ?? null,
    waiting_reason: t.waiting_reason ?? null,
    runtime_ms: t.runtime_ms,
    cost_usd: t.cost_usd ?? null,
    error: t.error ?? null,
    error_code: t.error_code ?? null,
    visuals: t.visuals ?? null,
    current_turn: t.turn,
    queue_paused: t.queue_paused === true,
    retry_pending: t.retry_pending === true,
    body: JSON.stringify(
      Object.fromEntries(
        Object.entries(t).filter(([field]) => !storedApart.has(field)),
      ),
    ),
  }) satisfies typeof tasks.$inferInsert;

/**
 * The state of a task's current turn. A budget raised for an earlier turn no
 * longer applies, so it is left out.
 */
export function encodeTurn(t: Task) {
  const raised = t.budget_raised_for_turn;
  const current = raised?.turn === t.turn ? raised : undefined;

  return {
    started_at: t.run_started_at ?? null,
    plan: t.plan ?? null,
    root_finished_at: t.root_finished_at ?? null,
    budget_raised_cost: current?.cost === true,
    budget_raised_runtime: current?.runtime === true,
  } satisfies Partial<typeof taskTurns.$inferInsert>;
}

/** A task's workspace. `saveTask` keeps the time of an earlier removal. */
export const encodeWorkspace = (t: Task) =>
  ({
    strategy: t.workspace_strategy,
    path: t.workspace ?? null,
    branch: t.branch ?? null,
    base_commit: t.base_commit ?? null,
    no_git: t.no_git === true,
    fallback: t.workspace_fallback ?? null,
    removed_at: t.workspace_removed ? t.updated_at : null,
    branch_deleted_at: t.branch_deleted ? t.updated_at : null,
  }) satisfies Omit<typeof taskWorkspaces.$inferInsert, "task_key">;

/** A task's provider session. */
export const encodeSession = (t: Task) =>
  ({
    session_id: t.session_id ?? null,
    owner: t.session_owner ?? null,
    state_ref: t.session_state_ref ?? null,
    cost_usd: t.session_cost_usd ?? null,
    deletion_version: t.session_deletion_version ?? null,
    folder_trust_pending: t.folder_trust_pending === true,
  }) satisfies Omit<typeof taskSessions.$inferInsert, "task_key">;

const fields = Object.keys(fieldColumns) as (keyof typeof fieldColumns)[];

/** A stored task, named by its id when malformed. */
export function decodeTask(row: StoredTask, parts: TaskParts): Task {
  const record = `task ${row.id}`;

  // The task schema checks the merged task, so the body needs no check alone.
  const task = decodeStored(z.unknown(), row.body, record) as Record<
    string,
    unknown
  >;

  // An absent field is stored as null or false.
  for (const field of fields) {
    const value = row[field];
    if (value !== null && value !== false) task[field] = value;
  }

  if (row.project === row.repository) delete task.project;
  else task.project = row.project;

  if (row.removed_at !== null) task.workspace_removed = true;
  if (row.branch_deleted_at !== null) task.branch_deleted = true;

  if (row.budget_raised_cost || row.budget_raised_runtime) {
    task.budget_raised_for_turn = {
      turn: row.turn,
      ...(row.budget_raised_cost && { cost: true }),
      ...(row.budget_raised_runtime && { runtime: true }),
    };
  }

  task.queue = parts.queue;
  task.pending_steers = parts.pending_steers;
  if (parts.pending_input) task.pending_input = parts.pending_input;

  return checkStored(storedTaskSchema, task, record);
}

/** A stored event row with a validated view of the fields this build knows. */
export function decodeEvent(
  row: Pick<
    typeof events.$inferSelect,
    "id" | "type" | "timestamp" | "occurred_at" | "data"
  >,
  taskId: string,
) {
  const stored = checkStored(eventRowSchema, row, `event ${row.id}`);

  const event = {
    ...stored,
    task_id: taskId,
    data: decodeStored(eventDataSchema, stored.data, `event ${stored.id}`),
  } satisfies EventEnvelope;

  return decodedEvent(event);
}
