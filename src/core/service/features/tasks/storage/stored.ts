import { and, eq } from "drizzle-orm";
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
import { events, tasks, taskTurns } from "./schema.ts";

const eventRowSchema = createSelectSchema(events).omit({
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

/**
 * The columns that make up a task: its row, the body and its current turn's
 * row. Reads join that turn with `currentTurn`.
 */
export const taskColumns = {
  id: tasks.id,
  owner: tasks.owner,
  status: tasks.status,
  created_at: tasks.created_at,
  conversation_id: tasks.conversation_id,
  repository: tasks.repository,
  current_turn: tasks.current_turn,
  body: tasks.body,
  plan: taskTurns.plan,
  root_finished_at: taskTurns.root_finished_at,
  sent_before_turn: taskTurns.sent_before_turn,
  budget_raised_cost: taskTurns.budget_raised_cost,
  budget_raised_runtime: taskTurns.budget_raised_runtime,
};

/** The join condition for a task's current turn, which a new task lacks. */
export const currentTurn = and(
  eq(taskTurns.task_id, tasks.id),
  eq(taskTurns.turn, tasks.current_turn),
);

/** A task read through `taskColumns`. The turn columns are null without a turn row. */
type StoredTask = typeof tasks.$inferSelect & {
  [K in keyof TurnFields]: TurnFields[K] | null;
};

type TurnFields = Pick<
  typeof taskTurns.$inferSelect,
  | "plan"
  | "root_finished_at"
  | "sent_before_turn"
  | "budget_raised_cost"
  | "budget_raised_runtime"
>;

/**
 * A task's row values, the rest of its fields as the body, and its current
 * turn's row. A budget raised for an earlier turn no longer applies, so it is
 * left out.
 */
export function encodeTask({
  id,
  owner,
  status,
  created_at,
  conversation_id,
  repository,
  turn,
  plan,
  root_finished_at,
  sent_before_turn,
  budget_raised_for_turn: raised,
  ...rest
}: Task) {
  const current = raised?.turn === turn ? raised : undefined;

  return {
    task: {
      id,
      owner,
      status,
      created_at,
      conversation_id: conversation_id ?? null,
      repository,
      current_turn: turn,
      body: JSON.stringify(rest),
    },
    turnState: {
      plan: plan ?? null,
      root_finished_at: root_finished_at ?? null,
      sent_before_turn: sent_before_turn ?? null,
      budget_raised_cost: current?.cost === true,
      budget_raised_runtime: current?.runtime === true,
    } satisfies TurnFields,
  };
}

/** A stored task, named by its id when malformed. */
export function decodeTask({
  body,
  conversation_id,
  current_turn: turn,
  plan,
  root_finished_at,
  sent_before_turn,
  budget_raised_cost: cost,
  budget_raised_runtime: runtime,
  ...columns
}: Pick<StoredTask, keyof typeof taskColumns>): Task {
  const record = `task ${columns.id}`;
  // The task schema checks the merged task, so the body needs no check alone.
  const rest = decodeStored(z.unknown(), body, record) as object;

  return checkStored(
    storedTaskSchema,
    {
      ...rest,
      ...columns,
      turn,
      ...(conversation_id !== null && { conversation_id }),
      ...(plan !== null && { plan }),
      ...(root_finished_at !== null && { root_finished_at }),
      ...(sent_before_turn !== null && { sent_before_turn }),
      ...((cost || runtime) && {
        budget_raised_for_turn: {
          turn,
          ...(cost && { cost: true }),
          ...(runtime && { runtime: true }),
        },
      }),
    },
    record,
  );
}

/** A stored event row with a validated view of the fields this build knows. */
export function decodeEvent(
  row: Pick<
    typeof events.$inferSelect,
    "id" | "task_id" | "type" | "timestamp" | "occurred_at" | "data"
  >,
) {
  const stored = checkStored(eventRowSchema, row, `event ${row.id}`);

  const event = {
    ...stored,
    data: decodeStored(eventDataSchema, stored.data, `event ${stored.id}`),
  } satisfies EventEnvelope;

  return decodedEvent(event);
}
