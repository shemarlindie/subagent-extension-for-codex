import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import { turnActivity } from "../reporting/activity.ts";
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
import { executionWorkspace } from "./session-root.ts";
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

  private historyChanged = false;

  private turns = new Map<string, Map<string, string>>();

  constructor(
    private client: AppServerClient,
    private state: ExecutionState,
    private ctx: RunContext,
  ) {}

  activity(fullEvents: boolean) {
    return turnActivity(
      this.ctx,
      this.state,
      fullEvents,
      this.titles,
      (origin) => this.rootTurn(origin),
    );
  }

  /** Records a child's identity from a spawn event on its parent thread. */
  lifecycle(threadId: string, item: NativeItem) {
    if (item.type === "subAgentActivity" && item.kind !== "started") {
      this.historyChanged = true;
    }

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

    if (method === "turn/completed") this.historyChanged = true;
    if (method === "turn/started") this.started(threadId, params.turn);

    if (trackPatch(this.state, method, params)) {
      this.ctx.execution?.save(this.state);
    }

    const origin = this.origin(threadId, params.turnId);
    if (origin) observe(method, params, origin);
  }

  private started(threadId: string, value: unknown) {
    const turn = nativeTurn.parse(value);

    if (turn.rootTurnId && this.ownsRootTurn(turn.rootTurnId)) {
      this.remember(threadId, turn.id, turn.rootTurnId);
    }
  }

  private remember(threadId: string, turnId: string, rootTurn: string) {
    const turns = this.turns.get(threadId) ?? new Map<string, string>();
    turns.set(turnId, rootTurn);
    this.turns.set(threadId, turns);
  }

  rootTurn(origin: ChildAgentOrigin) {
    return this.turns.get(origin.thread_id)?.get(origin.turn_id);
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
    const cwd = await executionWorkspace(this.ctx.task);

    const threads = await listEntries(this.client, "thread/list", descendant, {
      ancestorThreadId: this.state.threadId,
      includedThreadIds: [id],
      sourceKinds: ["subAgentThreadSpawn"],
      cwd,
    });

    const thread = threads.find(
      (entry) => entry.id === id && entry.cwd === cwd,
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

    const pending = new Set([
      ...(loaded ?? []),
      ...this.sources.keys(),
      ...(this.state.retained?.children ?? []),
    ]);

    collectChildren(rootItems, pending);

    // Each child's history can add more descendants to this set during iteration.
    for (const id of pending) {
      const thread = await this.readForReplay(this.descendant(id));
      if (!thread) continue;

      const turns = await this.readForReplay(this.ownedTurns(id));

      const retained = this.state.retained;

      if (retained && !retained.children.includes(id)) {
        retained.children.push(id);
        this.ctx.execution?.save(this.state);
      }

      for (const turn of turns ?? []) {
        if (turn.status === "inProgress") continue;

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

  /** Recover late lifecycle rows and terminal child items even if the original socket missed them. */
  async replayRetained(
    activity: ReturnType<typeof turnActivity>,
    retiring: boolean,
  ) {
    const { retained, threadId } = this.state;
    if (!retained || !threadId || !(retiring || this.historyChanged)) return;
    this.historyChanged = false;
    const roots: NativeItem[] = [];

    for (const rootTurn of Object.keys(retained.rootTurns)) {
      const items = await this.readForReplay(
        turnItems(this.client, threadId, rootTurn),
      );

      for (const item of items ?? []) {
        if (item.type !== "subAgentActivity") continue;
        roots.push(item);
        activity.completed(item, undefined, rootTurn);
      }
    }

    await this.replay(roots, activity);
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

      this.missingHistory();

      return undefined;
    }
  }

  /** A missing root or child history can hide edits. Record the gap once per turn. */
  missingHistory() {
    if (this.state.missingHistory) return;
    this.state.missingHistory = true;
    this.ctx.execution?.save(this.state, () => this.ctx.editUnrecorded());
  }

  private ownsRootTurn(id: string) {
    return id === this.state.turnId || this.state.retained?.rootTurns[id];
  }

  private async ownedTurns(threadId: string) {
    return (await listTurns(this.client, threadId)).filter((turn) => {
      if (!turn.rootTurnId || !this.ownsRootTurn(turn.rootTurnId)) return false;
      this.remember(threadId, turn.id, turn.rootTurnId);

      return true;
    });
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
