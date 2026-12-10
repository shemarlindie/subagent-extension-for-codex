import { createHash } from "node:crypto";

import type { AttachmentInput } from "../../../../shared/attachments/model.ts";
import { SendRejectedError } from "../../../../shared/tasks/conversation/send-errors.ts";
import type {
  BudgetRaise,
  Delivery,
  Sender,
  Task,
} from "../../../../shared/tasks/model.ts";
import type { SendState } from "../storage/message-store.ts";
import type { Store } from "../storage/store.ts";

export type SendOptions = {
  delivery?: Delivery;
  budget?: BudgetRaise;
  request_id?: string;
  attachments?: AttachmentInput[];
};

export type SentMessage = { task: Task; message_id: string; state: SendState };
export type RecordSend = (messageId: string, state: SendState) => void;

const rejection = (error: unknown) =>
  new SendRejectedError(
    error instanceof Error ? error.message : String(error),
    { cause: error },
  );

/** Coalesces validation and stores acceptance in the message's transaction. */
export class SendRequests {
  private pending = new Map<
    string,
    { fingerprint: string; result: Promise<SentMessage> }
  >();

  constructor(private store: Store) {}

  async run(
    owner: string,
    taskId: string,
    sender: Sender,
    message: string,
    options: SendOptions,
    send: (record: RecordSend) => Promise<SentMessage>,
  ): Promise<SentMessage> {
    // Ownership remains mandatory even when replaying a receipt. A missing
    // task stays unmarked: deletion also removes the receipts of sends it
    // accepted, so their absence proves nothing.
    const task = this.store.get(taskId, owner);
    const requestId = options.request_id;
    if (requestId === undefined) return send(() => {});

    if (!requestId.length || requestId.length > 200) {
      throw new SendRejectedError("Invalid send request ID");
    }

    const key = JSON.stringify([owner, taskId, sender, requestId]);

    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          message,
          delivery: options.delivery ?? "steer",
          budget: options.budget
            ? Object.entries(options.budget).sort(([a], [b]) =>
                a.localeCompare(b),
              )
            : null,
          // Left out when empty, so earlier receipts still match.
          ...(options.attachments?.length
            ? {
                attachments: options.attachments.map((a) =>
                  Object.entries(a).sort(([x], [y]) => x.localeCompare(y)),
                ),
              }
            : {}),
        }),
      )
      .digest("hex");

    const readReceipt = () =>
      this.store.messages.receipt(taskId, sender, requestId);

    const receipt = readReceipt();

    const pending = this.pending.get(key);
    const previous = receipt?.fingerprint ?? pending?.fingerprint;

    // The ID belongs to another payload, so this one was never accepted.
    if (previous !== undefined && previous !== fingerprint) {
      throw new SendRejectedError(
        "Send request ID was already used with a different payload",
      );
    }

    if (receipt) {
      return { task, message_id: receipt.message_id, state: receipt.state };
    }

    if (pending) return pending.result;

    // The reservation is set before control returns to the event loop, so a
    // concurrent retry joins this send even while validation awaits.
    const result = send((messageId, state) => {
      this.store.messages.accept(taskId, messageId, {
        request_id: requestId,
        fingerprint,
        accepted_as: state,
      });
    })
      .catch((error: unknown) => {
        // A send can fail after acceptance while waiting for shutdown. Only a
        // successful lookup with no receipt establishes that retry state can go.
        throw readReceipt() ? error : rejection(error);
      })
      .finally(() => {
        this.pending.delete(key);
      });

    this.pending.set(key, { fingerprint, result });

    return result;
  }
}

/** A published root takes an ordinary steer as a follow-up. */
export function messageDelivery(task: Task, options: SendOptions) {
  const delivery = options.delivery ?? "steer";

  return task.root_finished_at && delivery === "steer" ? "queue" : delivery;
}
