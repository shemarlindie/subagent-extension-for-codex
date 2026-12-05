import { lstat } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

import { z } from "zod";

import type { Task } from "../../../../core/shared/tasks/model.ts";
import type { AppServerClient } from "./app-server-client.ts";
import { NativeRequestError } from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import { within } from "./protocol-timeout.ts";
import {
  physicalRolloutPath,
  readSessionRoot,
  type SessionClient,
} from "./session-root.ts";

// Empty sourceKinds defaults to interactive sessions and can hide live workers.
const filters = {
  modelProviders: [],
  sourceKinds: [
    "cli",
    "vscode",
    "exec",
    "appServer",
    "subAgent",
    "subAgentReview",
    "subAgentCompact",
    "subAgentThreadSpawn",
    "subAgentOther",
    "unknown",
  ],
};

const identity = z.object({ id: z.uuid(), path: z.string() });
const childIdentity = identity.extend({ parent: z.uuid() });

const receipt = z.object({
  root: identity,
  ref: z.string(),
  children: z.array(childIdentity),
});

type Receipt = z.infer<typeof receipt>;

const child = identity.extend({
  parentThreadId: z.uuid(),
  source: z.object({
    subAgent: z.object({
      thread_spawn: z.object({ parent_thread_id: z.uuid() }),
    }),
  }),
});

function recordedTree(task: Task) {
  if (!task.session_deletion_version) return undefined;

  try {
    const previous = receipt.parse(JSON.parse(task.session_deletion_version));

    return previous.root.id === task.session_id &&
      previous.ref === task.session_state_ref
      ? previous
      : undefined;
  } catch {
    // A missing root requires a readable receipt. A present root can be verified again.
    return undefined;
  }
}

async function listBoth<T>(
  client: Pick<AppServerClient, "request">,
  schema: z.ZodType<T>,
  query: Record<string, unknown>,
) {
  const read = (archived: boolean) =>
    listEntries(client, "thread/list", schema, {
      ...filters,
      ...query,
      archived,
    });

  return [...(await read(false)), ...(await read(true))];
}

/** Checks native parent records independently of the ancestor list's filtering. */
export async function descendants(client: SessionClient, root: string) {
  const home = client.home;
  const rows = await listBoth(client, child, { ancestorThreadId: root });
  const parents = new Map(rows.map((row) => [row.id, row.parentThreadId]));

  if (rows.length !== parents.size) {
    throw new Error(
      "The Codex session tree changed during enumeration. Refresh the removal list.",
    );
  }

  for (const row of rows) {
    row.path = physicalRolloutPath(client, row.path);
    let parent: string | undefined = row.parentThreadId;
    const seen = new Set([row.id]);

    while (parent && parent !== root && !seen.has(parent)) {
      seen.add(parent);
      parent = parents.get(parent);
    }

    if (
      parent !== root ||
      row.id === root ||
      row.parentThreadId !==
        row.source.subAgent.thread_spawn.parent_thread_id ||
      !basename(row.path).endsWith(row.id + ".jsonl") ||
      !(
        relative(home, row.path).startsWith("sessions" + sep) ||
        dirname(row.path) === join(home, "archived_sessions")
      )
    ) {
      throw new Error(
        "Codex could not verify every child session in the tree.",
      );
    }
  }

  return rows
    .map(({ id, parentThreadId: parent, path }) => ({ id, parent, path }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function missingFile(path: string) {
  try {
    await lstat(path);

    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
}

function missingThread(error: unknown, id: string) {
  return (
    error instanceof NativeRequestError &&
    error.code === -32600 &&
    [
      `thread not loaded: ${id}`,
      `thread not found: ${id}`,
      `no rollout found for thread id ${id}`,
    ].includes(error.message)
  );
}

/** Requires positive visibility from the same ID-scoped query before accepting absence. */
async function confirmAbsence(
  client: Pick<AppServerClient, "request">,
  home: string,
  missing: Receipt["root"][],
  control?: string,
) {
  if (!control) {
    for (const archived of [false, true]) {
      const page = z.object({ data: z.array(identity) }).parse(
        await client.request("thread/list", {
          ...filters,
          archived,
          limit: 1,
        }),
      );

      control = page.data[0]?.id;
      if (control) break;
    }
  }

  if (!control || missing.some((row) => row.id === control)) {
    throw new Error(
      "Codex could not verify absence against a present session.",
    );
  }

  for (let start = 0; start < missing.length; start += 99) {
    const batch = missing.slice(start, start + 99);

    const rows: z.infer<typeof identity>[] = await listBoth(client, identity, {
      includedThreadIds: [control, ...batch.map((row) => row.id)],
    });

    if (rows.length !== 1 || rows[0]?.id !== control) {
      throw new Error(
        "Codex still lists a confirmed session or could not verify its absence.",
      );
    }

    for (const row of batch) {
      const read = await client
        .request("thread/read", { threadId: row.id, includeTurns: false })
        .catch((error: unknown) => {
          if (missingThread(error, row.id)) return undefined;
          throw error;
        });

      if (read !== undefined) {
        throw new Error("A confirmed Codex session is still readable.");
      }

      if (
        !(await missingFile(row.path)) ||
        !(await missingFile(
          join(home, "archived_sessions", basename(row.path)),
        ))
      ) {
        throw new Error("A confirmed Codex rollout still exists.");
      }
    }
  }
}

/** A passive read establishes identity and ancestry. Only the owning server can establish liveness. */
export async function sessionTree(client: SessionClient, task: Task) {
  const home = client.home;
  const previous = recordedTree(task);
  let root;

  try {
    root = (await readSessionRoot(client, task)).thread;
  } catch (error) {
    if (!previous || !missingThread(error, previous.root.id)) throw error;
    const archived = join(home, "archived_sessions", basename(previous.ref));

    if (!(await missingFile(previous.ref)) || !(await missingFile(archived))) {
      throw error;
    }

    // Native cleanup can remove the root rollout before removing its indexed tree.
    const children = await descendants(client, previous.root.id);

    const indexed = await listBoth(client, identity, {
      includedThreadIds: [previous.root.id],
    });

    if (
      indexed.some((row) => {
        const path = physicalRolloutPath(client, row.path);

        return (
          row.id !== previous.root.id ||
          (path !== previous.ref && path !== archived)
        );
      })
    ) {
      throw error;
    }

    if (children.length || indexed.length) {
      return currentTree(
        client,
        home,
        previous.root,
        previous.ref,
        children,
        previous,
        true,
      );
    }

    await confirmAbsence(client, home, [previous.root, ...previous.children]);

    return {
      tree: {
        root: previous.root.id,
        children: previous.children.map((x) => x.id),
        absent: true as const,
      },
      version: JSON.stringify({ ...previous, absent: true }),
    };
  }

  const children = await descendants(client, root.id);

  if (!root.path || !task.session_state_ref) {
    throw new Error("Codex did not identify the recorded root rollout.");
  }

  return currentTree(
    client,
    home,
    { id: root.id, path: root.path },
    task.session_state_ref,
    children,
    previous,
    false,
  );
}

async function currentTree(
  client: Pick<AppServerClient, "request">,
  home: string,
  root: Receipt["root"],
  ref: string,
  children: Receipt["children"],
  previous: Receipt | undefined,
  rootRolloutMissing: boolean,
) {
  const present = new Set(children.map((row) => row.id));
  const missing = previous?.children.filter((row) => !present.has(row.id));

  if (missing?.length) {
    await confirmAbsence(
      client,
      home,
      missing,
      rootRolloutMissing ? undefined : root.id,
    );
  }

  return {
    tree: {
      root: root.id,
      children: children.map((row) => row.id),
      absent: undefined,
    },
    version: JSON.stringify({
      root,
      ref,
      children,
      ...(rootRolloutMissing ? { rootRolloutMissing: true } : {}),
    }),
  };
}

/** Codex acknowledges each removed identity after replying to thread/delete. */
export async function deleteSessionTree(
  client: AppServerClient,
  task: Task,
  expected?: string,
) {
  const { tree, version } = await sessionTree(client, task);

  if (version !== expected) {
    throw new Error(
      "The Codex session tree changed. Review the removal list again.",
    );
  }

  if (tree.absent) return;

  const remaining = new Set([tree.root, ...tree.children]);
  const removed = Promise.withResolvers<void>();

  client.onNotification = (method, params) => {
    if (method === "thread/deleted" && typeof params.threadId === "string") {
      remaining.delete(params.threadId);
      if (!remaining.size) removed.resolve();
    }
  };

  await client.request("thread/delete", { threadId: tree.root });

  await within(
    removed.promise,
    "Codex did not confirm removal of every reviewed session. Refresh the removal list and retry.",
  );
}
