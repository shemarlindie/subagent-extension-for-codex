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
import { updateTurn, type CodexContext } from "../runtime/turn-context.ts";
import { nativeTool, recordNativeItem } from "./items.ts";
import { recordUsage } from "./usage.ts";

/** Keep the same item identity for live activity and the final history reconciliation. */
export function turnActivity(
  ctx: CodexContext,
  state: ExecutionState,
  fullEvents: boolean,
  titles: ReadonlyMap<string, string>,
  rootOfChild: (origin: ChildAgentOrigin) => string | undefined,
) {
  const run = { ctx, state };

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

    const turn = nativeRoot ? state.retained?.rootTurns[nativeRoot] : undefined;

    const serviceTurn =
      turn === ctx.task.turn && !ctx.task.execution?.root_finished
        ? undefined
        : turn;

    if (!origin && !serviceTurn) return ctx;

    return {
      ...ctx,
      emit: (type, data, at) =>
        ctx.emit(
          type,
          {
            ...data,
            ...(origin && { agent_origin: origin }),
            ...(serviceTurn && { service_turn: serviceTurn }),
          },
          at,
        ),
      fileChanged: (edit) => ctx.fileChanged(edit, serviceTurn),
      editUnrecorded: (path, source) =>
        ctx.editUnrecorded(path, source, serviceTurn),
    };
  }

  function observe(
    native: NativeItem,
    completed: boolean,
    origin?: ChildAgentOrigin,
    rootTurn?: string,
  ) {
    const item = { ...native, id: itemKey(native.id, origin, rootTurn) };
    const compaction = item.type === "contextCompaction";
    if (compaction && origin) return;

    if (state.observed.includes(item.id)) return;
    const tool = nativeTool(item, titles);
    const start = tool && !state.started?.includes(item.id);
    if (!completed && !start) return;

    const counts =
      compaction && state.compaction?.id === item.id
        ? state.compaction.tokens
        : undefined;

    const changes = completed
      ? {
          observed: [...state.observed, item.id],
          started: state.started?.filter((id) => id !== item.id),
          compaction: counts ? undefined : state.compaction,
        }
      : { started: [...(state.started ?? []), item.id] };

    updateTurn(run, changes, () => {
      const source = sourceContext(origin, rootTurn);

      if (start) {
        source.emit(
          "tool.started",
          tool,
          nativeTime(
            item.startedAtMs ?? (completed ? item.completedAtMs : undefined),
          ),
        );
      }

      if (!completed) return;

      if (compaction) {
        ctx.emit(
          "agent.compacted",
          counts ? { tokens: counts } : {},
          nativeTime(item.completedAtMs),
        );
      } else {
        recordNativeItem(source, item, fullEvents, tool, !!origin);
      }
    });

    if (completed && compacting?.id === item.id) compacting = undefined;
  }

  function started(item: NativeItem, origin?: ChildAgentOrigin) {
    if (item.type !== "contextCompaction") return observe(item, false, origin);
    if (origin) return;
    const cumulative = (state.usage ?? state.baseline)?.totalTokens;

    compacting =
      contextTokens !== undefined && cumulative !== undefined
        ? { id: itemKey(item.id), before: contextTokens, cumulative }
        : undefined;
  }

  return {
    completed(item: NativeItem, origin?: ChildAgentOrigin, rootTurn?: string) {
      if (!origin && item.type === "userMessage" && item.clientId) {
        ctx.steerTaken(item.clientId);
      }

      observe(item, true, origin, rootTurn);
    },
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
