import { existsSync } from "node:fs";

import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

import { logError } from "../../../../core/service/platform/logging/logger.ts";

/**
 * Claude ignores missing directories at startup. Register the folder before
 * sending the first message that can name a newly written attachment.
 */
export async function* messagesWithAttachmentAccess(
  messages: AsyncIterable<SDKUserMessage>,
  pendingFolder: string | undefined,
  register: (folder: string) => Promise<void>,
) {
  for await (const message of messages) {
    if (pendingFolder && existsSync(pendingFolder)) {
      try {
        await register(pendingFolder);
        pendingFolder = undefined;
      } catch (error) {
        // Claude can still handle the message with its current permissions.
        logError("provider.attachment_registration_failed", error);
      }
    }

    yield message;
  }
}
