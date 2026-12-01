import { basename, join, relative, sep } from "node:path";

import { z } from "zod";

import type { Task } from "../../../../core/shared/tasks/model.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { threadInfo } from "./native-history.ts";

const root = threadInfo.extend({ parentThreadId: z.null() });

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
    thread.cwd !== (task.workspace ?? task.repository) ||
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
