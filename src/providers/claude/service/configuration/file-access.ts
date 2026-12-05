import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { within } from "../../../../core/service/features/workspaces/workspace.ts";
import { dataDirectory } from "../../../../core/service/platform/service/environment.ts";
import { adminTokenPath } from "../../../../core/service/platform/service/token.ts";
import { scalarText } from "../../../../core/shared/text.ts";

const writeTools = ["Edit", "Write", "NotebookEdit"];
const searchTools = ["Grep", "Glob"];

/**
 * The admin token's real path. With it, a worker could ask the service for a
 * task without the sandbox it runs in.
 */
export async function claudeAdminToken() {
  return adminTokenPath(await actualPath(dataDirectory()));
}

/**
 * A deny rule for the token. `//` starts an absolute path, and Claude Code
 * matches Windows paths in their POSIX form, `/c/...`.
 */
export function adminTokenRule(token: string) {
  return `Read(${rulePath(token)})`;
}

/** An absolute path as a rule writes it. */
function rulePath(path: string) {
  const posix = path
    .replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)
    .replaceAll("\\", "/");

  return `/${posix}`;
}

/** A path with symlinks resolved. A new file resolves through its folder. */
async function actualPath(path: string) {
  try {
    return await realpath(path);
  } catch {
    try {
      return join(await realpath(dirname(path)), basename(path));
    } catch {
      return path;
    }
  }
}

/** Managed policy can drop deny rules. Check the native file tool's resolved target once. */
export async function deniedFileAccess(
  token: string,
  attachments: string,
  tool: string,
  input: Record<string, unknown>,
  workspace: string,
) {
  const writes = writeTools.includes(tool);
  const search = searchTools.includes(tool);
  if (tool !== "Read" && !writes && !search) return;

  const path = scalarText(
    input.file_path ?? input.notebook_path ?? input.path,
    workspace,
  );

  const target = await actualPath(resolve(workspace, path));

  if (search ? within(target, token) : target === token) {
    return "The admin token is off limits";
  }

  if (writes && within(attachments, target)) {
    return "Task attachments are read-only";
  }

  return undefined;
}

/** Claude Code's sandbox applies the Edit rule to every program. */
export function attachmentRules(folder: string) {
  const files = `${rulePath(folder)}/**`;

  return [`Edit(${files})`, `Write(${files})`];
}
