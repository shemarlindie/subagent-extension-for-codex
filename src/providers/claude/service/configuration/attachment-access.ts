import { existsSync } from "node:fs";
import { resolve } from "node:path";

import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

import { within } from "../../../../core/service/features/workspaces/workspace.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import { actualPath, rulePath, toolPath } from "./admin-token.ts";

/** File tools that change the file they name. */
const writeTools = ["Edit", "Write", "NotebookEdit"];

/**
 * Deny rules that keep the attachment folder fixed. Inside the sandbox,
 * Claude Code applies the Edit rule to every program.
 */
export function attachmentRules(folder: string) {
  const files = `${rulePath(folder)}/**`;

  return [`Edit(${files})`, `Write(${files})`];
}

/**
 * Whether a file tool would change an attachment. Managed policy can drop the
 * deny rules, so the task's hook checks this too.
 */
export async function editsAttachment(
  folder: string,
  tool: string,
  input: Record<string, unknown>,
  workspace: string,
) {
  if (!writeTools.includes(tool)) return false;

  return within(
    folder,
    await actualPath(resolve(workspace, toolPath(input, workspace))),
  );
}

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
