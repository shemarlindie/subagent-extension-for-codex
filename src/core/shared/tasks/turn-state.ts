import * as z from "zod";

import { deliveries } from "./model.ts";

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

/** State shared by the task scheduler and task storage. */
export const turnStateSchema = z.object({
  /** Limits raised after this turn stopped at a budget. */
  budget_raised_for_turn: z
    .looseObject({
      turn: z.number().int().nonnegative(),
      cost: z.literal(true).optional(),
      runtime: z.literal(true).optional(),
    })
    .optional(),
  /**
   * When the running turn's root reply was published while its worker still
   * runs. A restart completes the turn and charges its runtime to this time.
   */
  root_finished_at: z.string().optional(),
  /** Input held until the user retries the original prompt or its held turn. */
  retry_pending: z.literal(true).optional(),
  /** A copy of its profile's custom instructions when the task started. */
  profile_instructions: z.string().optional(),
  /**
   * Steers sent into the running turn that it hasn't taken yet. One the turn
   * ends without taking moves to the front of the queue.
   */
  pending_steers: z.array(taskMessageSchema),
  /** Messages that each start a turn of their own, in order. */
  queue: z.array(queuedMessageSchema),
  /** The number of turns started, including the current one. */
  turn: z.number().int().nonnegative(),
  /** Sum of finished turns in milliseconds. */
  runtime_ms: z.number().nonnegative(),
});

export type TurnState = z.infer<typeof turnStateSchema>;
export type TaskMessage = z.infer<typeof taskMessageSchema>;
export type QueuedMessage = z.infer<typeof queuedMessageSchema>;
