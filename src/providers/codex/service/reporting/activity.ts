import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { ChildAgentOrigin } from "../../../../core/shared/events/types.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { contextUsageSchema } from "../../../../core/shared/providers/session-reports.ts";
import {
  nativeItem,
  nativeItemKey,
  nativeTime,
  type NativeItem,
} from "../runtime/native-history.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { completeNativeTool, nativeTool, recordNativeItem } from "./items.ts";
import { recordUsage } from "./usage.ts";

/** Keep the same item identity for live activity and the final history reconciliation. */
export function turnActivity(
  ctx: RunContext,
  state: ExecutionState,
  fullEvents: boolean,
  titles: ReadonlyMap<string, string>,
  rootOfChild: (origin: ChildAgentOrigin) => string | undefined,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");

  const previous = optionsForProvider(
    ctx.task.provider_options,
    ctx.task.provider,
  );

  let contextTokens =
    !state.dispatched && ctx.task.session_id && state.baseline
      ? contextUsageSchema.safeParse(previous.context_usage).data?.total_tokens
      : undefined;
  let compacting:
    { id: string; before: number; cumulative: number } | undefined;

  function itemKey(
    id: string,
    origin?: ChildAgentOrigin,
    rootTurn = state.turnId,
  ) {
    return nativeItemKey(
      origin?.thread_id ?? state.threadId,
      origin?.turn_id ?? rootTurn,
      id,
    );
  }

  // Late child activity keeps its original service turn, including the scope of recorded edits.
  function sourceContext(
    origin?: ChildAgentOrigin,
    rootTurn?: string,
  ): RunContext {
    const nativeRoot = origin
      ? rootOfChild(origin)
      : (rootTurn ?? state.turnId);

    const turn = nativeRoot && state.retained?.rootTurns[nativeRoot];

    if (
      !turn ||
      (turn === ctx.task.turn && !ctx.task.execution?.root_finished)
    ) {
      return ctx;
    }

    return {
      ...ctx,
      emit: (type, data, at) =>
        ctx.emit(type, { ...data, service_turn: turn }, at),
      fileChanged: (edit) => ctx.fileChanged(edit, turn),
      editUnrecorded: (path, source) => ctx.editUnrecorded(path, source, turn),
    };
  }

  const started = (native: NativeItem, origin?: ChildAgentOrigin) => {
    const item = { ...native, id: itemKey(native.id, origin) };

    if (item.type === "contextCompaction") {
      if (origin) return;
      const cumulative = (state.usage ?? state.baseline)?.totalTokens;

      compacting =
        contextTokens !== undefined && cumulative !== undefined
          ? { id: item.id, before: contextTokens, cumulative }
          : undefined;

      return;
    }

    const tool = nativeTool(item, titles);

    if (
      !tool ||
      state.started?.includes(item.id) ||
      state.observed.includes(item.id)
    ) {
      return;
    }

    const ids = [...(state.started ?? []), item.id];

    checkpoint.save({ ...state, started: ids }, () =>
      sourceContext(origin).emit(
        "tool.started",
        {
          ...tool,
          ...(origin && { agent_origin: origin }),
        },
        nativeTime(item.startedAtMs),
      ),
    );

    state.started = ids;
  };

  const completed = (
    native: NativeItem,
    origin?: ChildAgentOrigin,
    rootTurn?: string,
  ) => {
    const item = { ...native, id: itemKey(native.id, origin, rootTurn) };

    if (origin && item.type === "contextCompaction") return;

    if (!origin && item.type === "userMessage" && item.clientId) {
      ctx.steerTaken(item.clientId);
    }

    if (state.observed.includes(item.id)) return;
    const observed = [...state.observed, item.id];
    const remaining = state.started?.filter((id) => id !== item.id);

    const counts =
      item.type === "contextCompaction" && state.compaction?.id === item.id
        ? state.compaction.tokens
        : undefined;

    const compaction = counts ? undefined : state.compaction;

    checkpoint.save(
      { ...state, observed, started: remaining, compaction },
      () => {
        const source = sourceContext(origin, rootTurn);
        const tool = nativeTool(item, titles);

        // Replay can recover a completed tool whose live start was missed.
        if (tool && !state.started?.includes(item.id)) {
          source.emit(
            "tool.started",
            {
              ...tool,
              ...(origin && { agent_origin: origin }),
            },
            nativeTime(item.startedAtMs ?? item.completedAtMs),
          );
        }

        // Image views and child lifecycle items use the same tool payload at start and completion.
        if (
          (item.type === "subAgentActivity" || item.type === "imageView") &&
          tool
        ) {
          completeNativeTool(source, item, tool, origin);
        } else if (item.type === "contextCompaction") {
          ctx.emit(
            "agent.compacted",
            counts ? { tokens: counts } : {},
            nativeTime(item.completedAtMs),
          );
        } else {
          recordNativeItem(source, item, fullEvents, origin);
        }
      },
    );

    if (compacting?.id === item.id) compacting = undefined;
    state.compaction = compaction;
    state.observed = observed;
    state.started = remaining;
  };

  return {
    completed,
    notify(
      method: string,
      params: Record<string, unknown>,
      origin?: ChildAgentOrigin,
    ) {
      if (!origin && method === "thread/tokenUsage/updated") {
        contextTokens = recordUsage(ctx, state, params.tokenUsage, compacting);
        compacting = undefined;
      } else if (method === "item/started") {
        started(nativeItem.parse(params.item), origin);
      } else if (
        !origin &&
        method === "item/agentMessage/delta" &&
        typeof params.itemId === "string" &&
        typeof params.delta === "string"
      ) {
        const id = itemKey(params.itemId);
        if (!state.observed.includes(id)) ctx.delta(id, params.delta);
      }
    },
  };
}
