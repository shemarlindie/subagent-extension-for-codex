import { createSelectSchema } from "drizzle-orm/zod";
import { z } from "zod";

import { decodedEvent } from "../../../../shared/events/decode.ts";
import type { EventEnvelope } from "../../../../shared/events/event-contract.ts";
import {
  approvalModeSchema,
  deliveries,
  providerOptionsSchema,
  roles,
  statuses,
  type Task,
} from "../../../../shared/tasks/model.ts";
import { wrapUpSchema } from "../../../../shared/tasks/wrap-up-contract.generated.ts";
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

const message = z.looseObject({
  id: z.string(),
  message: z.string(),
  from: sender,
  submission: z.enum(["attempted", "absent", "uncertain"]).optional(),
  attachment_titles: z.array(z.string()).optional(),
});

const queuedMessage = message.extend({
  delivery: z.enum(deliveries),
  recorded: z.boolean().optional(),
});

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
  budget_raised_for_turn: z
    .looseObject({
      turn: z.number().int().nonnegative(),
      cost: z.literal(true).optional(),
      runtime: z.literal(true).optional(),
    })
    .optional(),
  created_by: sender,
  status: z.enum(statuses),
  execution: z
    .object({
      turn: z.number().int().positive(),
      owner: z.string(),
      sent_before: z.number().int().nonnegative(),
      deadline: z.number().nullable(),
      retrying_held_turn: z.literal(true).optional(),
      runtime_expired: z.literal(true).optional(),
      root_finished: z.literal(true).optional(),
      wrap_up: wrapUpSchema.optional(),
      inputs: z
        .array(
          z.object({
            key: z.string(),
            id: z.string(),
            required_decider: z.enum(["user", "parent_agent"]),
            answer: z
              .object({
                approved: z.boolean(),
                input: z.record(z.string(), z.unknown()).optional(),
                message: z.string().optional(),
              })
              .optional(),
          }),
        )
        .optional(),
      state: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  steer_decisions: z
    .record(
      z.string(),
      z.object({ resend: z.boolean(), submission_id: z.string().optional() }),
    )
    .optional(),
  retry_pending: z.literal(true).optional(),
  next_submission_id: z.string().optional(),
  error_code: z.string().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  pending_input: z
    .looseObject({
      id: z.string(),
      tool: z.string(),
      kind: z.enum(["question", "permission"]),
      required_decider: z.enum(["user", "parent_agent"]).optional(),
      input: z.record(z.string(), z.unknown()),
    })
    .optional(),
  profile_instructions: z.string().optional(),
  instructions_sent: z.number().int().nonnegative(),
  pending_steers: z.array(message),
  queue: z.array(queuedMessage),
  removed_queue: z.array(queuedMessage).optional(),
  turn: z.number().int().nonnegative(),
  runtime_ms: z.number().nonnegative(),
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
