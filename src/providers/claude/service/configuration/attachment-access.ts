import { resolve } from "node:path";

import { within } from "../../../../core/service/features/workspaces/workspace.ts";
import { actualPath, rulePath, toolPath } from "./admin-token.ts";

/** File tools that change the file they name. */
const writeTools = ["Edit", "Write", "NotebookEdit"];

/** File rules also cover a first attachment that arrives mid-turn. */
export function attachmentRules(folder: string) {
  const files = `${rulePath(folder)}/**`;

  return {
    read: `Read(${files})`,
    deny: [`Edit(${files})`, `Write(${files})`],
  };
}

/**
 * Whether a file tool would change an attachment. Org policy can drop the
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
