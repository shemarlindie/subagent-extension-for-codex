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
import { events, tasks } from "./schema.ts";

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

/** The columns of a task row that make up the task: its own and the body. */
export const taskColumns = {
  id: tasks.id,
  owner: tasks.owner,
  status: tasks.status,
  created_at: tasks.created_at,
  conversation_id: tasks.conversation_id,
  repository: tasks.repository,
  body: tasks.body,
};

type TaskRow = {
  [K in keyof typeof taskColumns]: (typeof tasks.$inferSelect)[K];
};

/** A task's row values: the fields with their own columns, and the rest as the body. */
export function encodeTask({
  id,
  owner,
  status,
  created_at,
  conversation_id,
  repository,
  ...rest
}: Task): TaskRow {
  return {
    id,
    owner,
    status,
    created_at,
    conversation_id: conversation_id ?? null,
    repository,
    body: JSON.stringify(rest),
  };
}

/** A stored task row, named by its id when malformed. */
export function decodeTask({
  body,
  conversation_id,
  ...columns
}: TaskRow): Task {
  const record = `task ${columns.id}`;
  // The task schema checks the merged task, so the body needs no check alone.
  const rest = decodeStored(z.unknown(), body, record) as object;

  return checkStored(
    storedTaskSchema,
    {
      ...rest,
      ...columns,
      ...(conversation_id !== null && { conversation_id }),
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
