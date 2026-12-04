import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

import { z } from "zod";

import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import type { Task } from "../../../../core/shared/tasks/model.ts";
import type { storedOptions } from "../../shared/settings.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { threadInfo } from "./native-history.ts";

export type SessionClient = Pick<
  AppServerClient,
  "request" | "home" | "reportedHome"
>;

/** Codex may return either spelling, including for a rollout already removed during cleanup. */
export function physicalRolloutPath(client: SessionClient, path: string) {
  if (client.home === client.reportedHome) return path;
  const suffix = relative(client.reportedHome, path);

  return suffix.startsWith("sessions" + sep) ||
    suffix.startsWith("archived_sessions" + sep)
    ? join(client.home, suffix)
    : path;
}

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

/** The saved rollout identifies its home even for tasks created before the handshake recorded it. */
export function verifySessionHome(task: Task, home: string) {
  const ref = task.session_state_ref;

  const { effective } = optionsForProvider<z.infer<typeof storedOptions>>(
    task.provider_options,
    "codex",
  );

  if (
    (effective?.home && effective.home !== home) ||
    (ref && !relative(home, ref).startsWith("sessions" + sep))
  ) {
    const boundary = ref?.lastIndexOf(sep + "sessions" + sep) ?? -1;

    const expected =
      effective?.home ??
      (boundary >= 0 ? ref?.slice(0, boundary) || sep : undefined);

    throw new Error(
      `The saved session belongs to a different Codex home. Restore ${expected ?? "the original home"} and retry.`,
    );
  }
}

/** Verifies the recorded rollout, including its native location after archive. */
export async function readSessionRoot(client: SessionClient, task: Task) {
  const home = client.home;
  verifySessionHome(task, home);
  const id = task.session_id;
  const ref = task.session_state_ref;

  if (!id || !ref || !basename(ref).endsWith(id + ".jsonl")) {
    throw new Error("The recorded Codex session location cannot be verified.");
  }

  const { thread } = z.object({ thread: root }).parse(
    await client.request("thread/read", {
      threadId: id,
      includeTurns: false,
    }),
  );

  if (thread.path) thread.path = physicalRolloutPath(client, thread.path);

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
  client: SessionClient,
  task: Task,
  archived: boolean,
) {
  const current = await readSessionRoot(client, task);
  if (current.archived === archived) return;

  await client.request(archived ? "thread/archive" : "thread/unarchive", {
    threadId: current.thread.id,
  });
}
