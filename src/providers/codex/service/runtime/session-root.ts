import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

import { z } from "zod";

import type { Task } from "../../../../core/shared/tasks/model.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { threadInfo } from "./native-history.ts";

const root = threadInfo.extend({ parentThreadId: z.null() });

/** The native worker and its shell use the physical working directory. */
export function executionWorkspace(task: Task) {
  return realpath(task.workspace ?? task.repository);
}

/** Native history can use the physical parent of an already removed managed worktree. */
async function matchesWorkspace(task: Task, cwd: string) {
  const saved = task.workspace ?? task.repository;
  if (cwd === saved) return true;
  if (!task.workspace || task.workspace_strategy !== "worktree") return false;

  return cwd === join(await realpath(dirname(saved)), basename(saved));
}

/** Verifies the recorded rollout, including its native location after archive. */
export async function readSessionRoot(
  client: Pick<AppServerClient, "request">,
  task: Task,
  home: string,
) {
  const id = task.session_id;
  const ref = task.session_state_ref;

  if (
    !id ||
    !ref ||
    !relative(home, ref).startsWith("sessions" + sep) ||
    !basename(ref).endsWith(id + ".jsonl")
  ) {
    throw new Error("The recorded Codex session location cannot be verified.");
  }

  const { thread } = z.object({ thread: root }).parse(
    await client.request("thread/read", {
      threadId: id,
      includeTurns: false,
    }),
  );

  const archived =
    thread.path === join(home, "archived_sessions", basename(ref));

  if (
    thread.id !== id ||
    !(await matchesWorkspace(task, thread.cwd)) ||
    (!archived && thread.path !== ref)
  ) {
    throw new Error("Codex returned a different session root or location.");
  }

  return { thread, archived };
}

/** Changes archive state only for the verified task root. Codex handles its children. */
export async function setRootArchived(
  client: Pick<AppServerClient, "request">,
  task: Task,
  home: string,
  archived: boolean,
) {
  const current = await readSessionRoot(client, task, home);
  if (current.archived === archived) return;

  await client.request(archived ? "thread/archive" : "thread/unarchive", {
    threadId: current.thread.id,
  });
}
