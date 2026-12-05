import { z } from "zod";

import { approvalDeciderSchema, deliveries } from "./model.ts";
import { wrapUpSchema } from "./wrap-up-contract.generated.ts";

/** A follow-up keeps its identity and any native submission receipt when it moves between queues. */
const taskMessageSchema = z.looseObject({
  id: z.string(),
  message: z.string(),
  from: z.enum(["user", "parent"]),
  submission: z.enum(["attempted", "absent", "uncertain"]).optional(),
  attachment_titles: z.array(z.string()).optional(),
});

const queuedMessageSchema = taskMessageSchema.extend({
  delivery: z.enum(deliveries),
  /** A steer moved back to the queue already has its instruction event. */
  recorded: z.boolean().optional(),
});

/** A replayable input belongs to one execution and keeps its original service identity. */
const executionInput = z.object({
  key: z.string(),
  id: z.string(),
  required_decider: approvalDeciderSchema,
  answer: z
    .object({
      approved: z.boolean(),
      input: z.record(z.string(), z.unknown()).optional(),
      message: z.string().optional(),
    })
    .optional(),
});

const executionSchema = z.object({
  turn: z.number().int().positive(),
  owner: z.string(),
  sent_before: z.number().int().nonnegative(),
  deadline: z.number().nullable(),
  runtime_expired: z.literal(true).optional(),
  /** Keep the workspace protected if retry cannot verify the owner. */
  retrying_held_turn: z.literal(true).optional(),
  /** The root reply is durable while descendants still own this execution. */
  root_finished: z.literal(true).optional(),
  /** When the native turn finished, so abandoning it charges no later time. */
  completed_at: z.number().optional(),
  inputs: z.array(executionInput).optional(),
  wrap_up: wrapUpSchema.optional(),
  state: z.record(z.string(), z.unknown()).optional(),
});

/** State shared by the task scheduler and its stored task body. */
export const turnStateSchema = z.object({
  /** Limits raised after this turn stopped at a budget. */
  budget_raised_for_turn: z
    .looseObject({
      turn: z.number().int().nonnegative(),
      cost: z.literal(true).optional(),
      runtime: z.literal(true).optional(),
    })
    .optional(),
  /** Private checkpoint for the current service turn. */
  execution: executionSchema.optional(),
  /** A user decision keyed by the original message ID. */
  steer_decisions: z
    .record(
      z.string(),
      z.object({ resend: z.boolean(), submission_id: z.string().optional() }),
    )
    .optional(),
  /** Input held until the user retries the original prompt or reattaches its turn. */
  retry_pending: z.literal(true).optional(),
  next_submission_id: z.string().optional(),
  /** A copy of its profile's custom instructions when the task started. */
  profile_instructions: z.string().optional(),
  /**
   * How many of the task's stored messages the worker's session has received;
   * a resumed session gets only the rest.
   */
  instructions_sent: z.number().int().nonnegative(),
  /**
   * Steers sent into the running turn that it hasn't taken yet. One the turn
   * ends without taking moves to the front of the queue.
   */
  pending_steers: z.array(taskMessageSchema),
  /** Messages that each start a turn of their own, in order. */
  queue: z.array(queuedMessageSchema),
  /**
   * The latest messages removed from the queue, newest last, kept for the
   * user's undo. Task reads leave them out.
   */
  removed_queue: z.array(queuedMessageSchema).optional(),
  /** The number of turns started, including the current one. */
  turn: z.number().int().nonnegative(),
  /** Sum of finished turns in milliseconds. */
  runtime_ms: z.number().nonnegative(),
});

export type TurnState = z.infer<typeof turnStateSchema>;
export type ExecutionInput = z.infer<typeof executionInput>;
export type TaskMessage = z.infer<typeof taskMessageSchema>;
export type QueuedMessage = z.infer<typeof queuedMessageSchema>;
