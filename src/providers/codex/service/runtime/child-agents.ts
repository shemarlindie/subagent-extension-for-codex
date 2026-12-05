import { z } from "zod";

import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import { turnActivity } from "../reporting/activity.ts";
import { childName } from "../reporting/child-activity.ts";
import { ConnectionLost } from "./app-server-client.ts";
import { listEntries } from "./list-entries.ts";
import {
  listTurns,
  nativeItem,
  nativeTurn,
  turnItems,
  type NativeItem,
  type NativeTurn,
} from "./native-history.ts";
import { executionWorkspace } from "./session-root.ts";
import { updateTurn, type ConnectedTurn } from "./turn-context.ts";

const spawnSource = z.object({
  subAgent: z.object({
    thread_spawn: z.object({ agent_path: z.string().nullish() }),
  }),
});

const descendant = z.object({
  id: z.string(),
  parentThreadId: z.string(),
  name: z.string().nullish(),
  cwd: z.string(),
  source: z.unknown(),
});

export type ChildAgents = ReturnType<typeof childAgents>;

/** Matches child events on the root subscription to their native thread and turn. */
export function childAgents(
  { client, ctx, state }: ConnectedTurn,
  fullEvents: boolean,
) {
  const titles = new Map<string, string>();

  const sources = new Map<
    string,
    Pick<ChildAgentOrigin, "parent_thread_id" | "name">
  >();

  let historyChanged = false;

  const turns = new Map<string, string>();

  const key = (thread: string, turn: string) => JSON.stringify([thread, turn]);

  const activity = turnActivity(ctx, state, fullEvents, titles, (origin) =>
    turns.get(key(origin.thread_id, origin.turn_id)),
  );

  /** Records a child's identity from a spawn event on its parent thread. */
  function lifecycle(threadId: string, item: NativeItem) {
    if (item.type !== "subAgentActivity") return;

    if (item.kind !== "started") {
      historyChanged = true;
    } else if (typeof item.agentThreadId === "string") {
      sources.set(item.agentThreadId, {
        parent_thread_id: threadId,
        name: childName(item.agentPath),
      });
    }
  }

  /** Route root and child activity after checking which turn owns the event. */
  function observe(
    method: string,
    params: Record<string, unknown>,
    origin?: ChildAgentOrigin,
    earlierRoot?: string,
  ) {
    if (method === "item/completed" && typeof params.threadId === "string") {
      const item = nativeItem.parse(params.item);
      if (earlierRoot && item.type !== "subAgentActivity") return;
      lifecycle(params.threadId, item);
      activity.completed(item, origin, earlierRoot);
    } else {
      activity.notify(method, params, origin);
    }
  }

  /** Forward live child activity only once the thread and its root turn are known. */
  function notify(
    threadId: string,
    method: string,
    params: Record<string, unknown>,
  ) {
    if (method === "turn/completed") historyChanged = true;

    if (method === "turn/started") {
      trackTurn(threadId, nativeTurn.parse(params.turn));
    }

    const turnId = params.turnId;
    const source = sources.get(threadId);

    if (
      source &&
      typeof turnId === "string" &&
      turns.has(key(threadId, turnId))
    ) {
      observe(method, params, {
        ...source,
        thread_id: threadId,
        turn_id: turnId,
      });
    }
  }

  /** A native child turn belongs to its explicit root, including one already published. */
  function trackTurn(threadId: string, turn: NativeTurn) {
    const root = turn.rootTurnId;

    if (!root || (root !== state.turnId && !state.retained?.rootTurns[root])) {
      return false;
    }

    turns.set(key(threadId, turn.id), root);

    return true;
  }

  /** Returns the origin of a live child turn after verifying its ancestry and workspace. */
  async function admit(threadId: string, turnId: string) {
    if (!state.policy.effective?.subagents) return undefined;
    const turns = await readChild(threadId);

    return turns?.find(
      ({ turn }) => turn.id === turnId && turn.status === "inProgress",
    )?.origin;
  }

  async function readChild(id: string) {
    const cwd = await executionWorkspace(ctx.task);

    const threads = await listEntries(client, "thread/list", descendant, {
      ancestorThreadId: state.threadId,
      includedThreadIds: [id],
      sourceKinds: ["subAgentThreadSpawn"],
      cwd,
    });

    const thread = threads.find(
      (entry) => entry.id === id && entry.cwd === cwd,
    );

    if (!thread) return undefined;

    const spawn = spawnSource.safeParse(thread.source).data?.subAgent
      .thread_spawn;

    const source = {
      parent_thread_id: thread.parentThreadId,
      name: childName(spawn?.agent_path) ?? sources.get(id)?.name,
    };

    sources.set(id, source);
    if (thread.name) titles.set(id, thread.name);
    const retained = state.retained;

    if (retained && !retained.children.includes(id)) {
      retained.children.push(id);
      ctx.execution.save(state);
    }

    return (await listTurns(client, id))
      .filter((turn) => trackTurn(id, turn))
      .map((turn) => ({
        turn,
        origin: { ...source, thread_id: id, turn_id: turn.id },
      }));
  }

  /** Rebuilds child and turn identities for live notifications after reconnecting. */
  async function reconnect() {
    if (!state.policy.effective?.subagents) return;

    try {
      for (const id of await client.loadedThreads()) {
        if (id !== state.threadId) await readChild(id);
      }
    } catch (error) {
      // Replay can recover missed events. Requests verify ownership separately.
      if (error instanceof ConnectionLost) throw error;
    }
  }

  /** Recovers activity from descendants of the current root turn, including closed children. */
  async function replay(rootItems: NativeItem[]) {
    if (!state.policy.effective?.subagents) return;
    const loaded = await readForReplay(client.loadedThreads());

    const pending = new Set([
      ...(loaded ?? []),
      ...sources.keys(),
      ...(state.retained?.children ?? []),
    ]);

    collectChildren(rootItems, pending);

    // Each child's history can add more descendants to this set during iteration.
    for (const id of pending) {
      if (id === state.threadId) continue;
      const turns = await readForReplay(readChild(id));

      for (const { turn, origin } of turns ?? []) {
        if (turn.status === "inProgress") continue;

        const items = await readForReplay(turnItems(client, id, turn.id));

        if (!items) continue;
        collectChildren(items, pending);
        for (const item of items) activity.completed(item, origin);
      }
    }
  }

  /** Recover late lifecycle rows and terminal child items even if the original socket missed them. */
  async function replayRetained(retiring: boolean) {
    const { retained, threadId } = state;
    if (!retained || !threadId || !(retiring || historyChanged)) return;
    historyChanged = false;
    const roots: NativeItem[] = [];

    for (const rootTurn of Object.keys(retained.rootTurns)) {
      const items = await readForReplay(turnItems(client, threadId, rootTurn));

      for (const item of items ?? []) {
        if (item.type === "subAgentActivity") {
          activity.completed(item, undefined, rootTurn);
        } else if (item.type !== "collabAgentToolCall") {
          continue;
        }

        roots.push(item);
      }
    }

    await replay(roots);
  }

  async function readForReplay<T>(read: Promise<T>) {
    try {
      return await read;
    } catch (error) {
      if (error instanceof ConnectionLost) throw error;

      logError("provider.child_history_failed", error, {
        provider: "codex",
        task_id: ctx.task.id,
      });

      missingHistory();

      return undefined;
    }
  }

  /** A missing root or child history can hide edits. Record the gap once per turn. */
  function missingHistory() {
    if (state.missingHistory) return;

    updateTurn({ ctx, state }, { missingHistory: true }, () =>
      ctx.editUnrecorded(),
    );
  }

  return {
    activity,
    observe,
    notify,
    admit,
    reconnect,
    replay,
    replayRetained,
    missingHistory,
  };
}

function collectChildren(items: NativeItem[], ids: Set<string>) {
  for (const item of items) {
    if (
      item.type === "subAgentActivity" &&
      typeof item.agentThreadId === "string"
    ) {
      ids.add(item.agentThreadId);
    } else if (
      item.type === "collabAgentToolCall" &&
      Array.isArray(item.receiverThreadIds)
    ) {
      for (const id of item.receiverThreadIds) {
        if (typeof id === "string") ids.add(id);
      }
    }
  }
}
