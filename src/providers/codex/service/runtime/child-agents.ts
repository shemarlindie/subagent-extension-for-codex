import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import type { turnActivity } from "../reporting/activity.ts";
import { childName } from "../reporting/child-activity.ts";
import { ConnectionLost, type AppServerClient } from "./app-server-client.ts";
import { trackPatch } from "./file-approvals.ts";
import { listEntries } from "./list-entries.ts";
import {
  listTurns,
  nativeTurn,
  turnItems,
  type NativeItem,
} from "./native-history.ts";
import type { ExecutionState } from "./task-server.ts";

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

/** Matches child events on the root subscription to their native thread and turn. */
export class ChildAgents {
  readonly titles = new Map<string, string>();
  private sources = new Map<
    string,
    Pick<ChildAgentOrigin, "parent_thread_id" | "name">
  >();

  private turns = new Map<string, Set<string>>();

  constructor(
    private client: AppServerClient,
    private state: ExecutionState,
    private ctx: RunContext,
  ) {}

  /** Records a child's identity from a spawn event on its parent thread. */
  spawned(threadId: string, item: NativeItem) {
    if (
      item.type === "subAgentActivity" &&
      item.kind === "started" &&
      typeof item.agentThreadId === "string"
    ) {
      this.sources.set(item.agentThreadId, {
        parent_thread_id: threadId,
        name: childName(item.agentPath),
      });
    }
  }

  /** Forwards live activity to the observer once both the child and its turn are known. */
  notify(
    method: string,
    params: Record<string, unknown>,
    observe: (
      method: string,
      params: Record<string, unknown>,
      origin: ChildAgentOrigin,
    ) => void,
  ) {
    const threadId = params.threadId;

    if (
      typeof threadId !== "string" ||
      !this.state.policy.effective?.subagents
    ) {
      return;
    }

    if (method === "turn/started") this.started(threadId, params.turn);

    if (trackPatch(this.state, method, params)) {
      this.ctx.execution?.save(this.state);
    }

    const origin = this.origin(threadId, params.turnId);
    if (origin) observe(method, params, origin);
  }

  private started(threadId: string, value: unknown) {
    const turn = nativeTurn.parse(value);

    if (turn.rootTurnId && turn.rootTurnId === this.state.turnId) {
      this.remember(threadId, turn.id);
    }
  }

  private remember(threadId: string, turnId: string) {
    const turns = this.turns.get(threadId) ?? new Set<string>();
    turns.add(turnId);
    this.turns.set(threadId, turns);
  }

  private origin(
    threadId: string,
    turnId: unknown,
  ): ChildAgentOrigin | undefined {
    const source = this.sources.get(threadId);

    if (
      !source ||
      typeof turnId !== "string" ||
      !this.turns.get(threadId)?.has(turnId)
    ) {
      return undefined;
    }

    return { thread_id: threadId, turn_id: turnId, ...source };
  }

  /** Returns the origin of a live child turn after verifying its ancestry and workspace. */
  async admit(threadId: string, turnId: string) {
    if (!this.state.policy.effective?.subagents) return undefined;
    if (!(await this.descendant(threadId))) return undefined;
    const turns = await this.ownedTurns(threadId);

    if (
      !turns.some((turn) => turn.id === turnId && turn.status === "inProgress")
    ) {
      return undefined;
    }

    return this.origin(threadId, turnId);
  }

  private async descendant(id: string) {
    const threads = await listEntries(this.client, "thread/list", descendant, {
      ancestorThreadId: this.state.threadId,
      includedThreadIds: [id],
      sourceKinds: ["subAgentThreadSpawn"],
      cwd: this.ctx.task.workspace,
    });

    const thread = threads.find(
      (entry) => entry.id === id && entry.cwd === this.ctx.task.workspace,
    );

    if (thread) {
      const spawn = spawnSource.safeParse(thread.source).data?.subAgent
        .thread_spawn;

      this.sources.set(id, {
        parent_thread_id: thread.parentThreadId,
        name: childName(spawn?.agent_path) ?? this.sources.get(id)?.name,
      });

      if (thread.name) this.titles.set(id, thread.name);
    }

    return thread;
  }

  private async loaded() {
    const ids = await listEntries(
      this.client,
      "thread/loaded/list",
      z.string(),
    );

    return ids.filter((id) => id !== this.state.threadId);
  }

  /** Rebuilds child and turn identities for live notifications after reconnecting. */
  async reconnect() {
    if (!this.state.policy.effective?.subagents) return;

    try {
      for (const id of await this.loaded()) {
        if (await this.descendant(id)) await this.ownedTurns(id);
      }
    } catch (error) {
      // Replay can recover missed events. Requests verify ownership separately.
      if (error instanceof ConnectionLost) throw error;
    }
  }

  /** Recovers activity from descendants of the current root turn, including closed children. */
  async replay(
    rootItems: NativeItem[],
    activity: ReturnType<typeof turnActivity>,
  ) {
    if (!this.state.policy.effective?.subagents) return;
    const loaded = await this.readForReplay(this.loaded());
    const pending = new Set([...(loaded ?? []), ...this.sources.keys()]);
    collectChildren(rootItems, pending);

    // Each child's history can add more descendants to this set during iteration.
    for (const id of pending) {
      const thread = await this.readForReplay(this.descendant(id));
      if (!thread) continue;

      const turns = await this.readForReplay(this.ownedTurns(id));

      for (const turn of turns ?? []) {
        const origin = {
          thread_id: id,
          parent_thread_id: thread.parentThreadId,
          name: this.sources.get(id)?.name,
          turn_id: turn.id,
        };

        const items = await this.readForReplay(
          turnItems(this.client, id, turn.id),
        );

        if (!items) continue;
        collectChildren(items, pending);
        for (const item of items) activity.completed(item, origin);
      }
    }
  }

  private async readForReplay<T>(read: Promise<T>) {
    try {
      return await read;
    } catch (error) {
      if (error instanceof ConnectionLost) throw error;

      logError("provider.child_history_failed", error, {
        provider: "codex",
        task_id: this.ctx.task.id,
      });

      // Missing child history can hide edits even after the root finishes.
      this.ctx.editUnrecorded();

      return undefined;
    }
  }

  private async ownedTurns(threadId: string) {
    const turns = (await listTurns(this.client, threadId)).filter(
      (turn) => turn.rootTurnId && turn.rootTurnId === this.state.turnId,
    );

    for (const turn of turns) this.remember(threadId, turn.id);

    return turns;
  }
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
