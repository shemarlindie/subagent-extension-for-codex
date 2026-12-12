import { SendRejectedError } from "../tasks/conversation/send-errors.ts";

/** A service tool reply. Only confirmed send rejections carry a retry marker. */
export type ToolReply =
  { result: unknown } | { error: string; send_rejected?: true };

/** Returns a tool's result or throws the service's error with its retry semantics. */
export function unwrapToolReply<T>(reply: ToolReply): T {
  if ("error" in reply) {
    const Failure = reply.send_rejected === true ? SendRejectedError : Error;
    throw new Failure(reply.error);
  }

  return reply.result as T;
}
