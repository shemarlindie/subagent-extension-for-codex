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
import { events } from "./schema.ts";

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

/** A stored task body, named by its row's id when malformed. */
export function decodeTask(id: string, body: string): Task {
  return decodeStored(storedTaskSchema, body, `task ${id}`);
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
