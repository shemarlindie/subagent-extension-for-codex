import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { optionsForProvider } from "../../../../core/shared/providers/options.ts";
import { contextUsageSchema } from "../../../../core/shared/providers/session-reports.ts";
import { nativeItem, type NativeItem } from "../runtime/native-history.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { nativeTool, recordNativeItem } from "./items.ts";
import { recordUsage } from "./usage.ts";

/** Keep the same item identity for live activity and the final history reconciliation. */
export function turnActivity(
  ctx: RunContext,
  state: ExecutionState,
  fullEvents: boolean,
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

  const started = (item: NativeItem) => {
    if (item.type === "contextCompaction") {
      const cumulative = (state.usage ?? state.baseline)?.totalTokens;

      compacting =
        contextTokens !== undefined && cumulative !== undefined
          ? { id: item.id, before: contextTokens, cumulative }
          : undefined;

      return;
    }

    const tool = nativeTool(item);

    if (
      !tool ||
      state.started?.includes(item.id) ||
      state.observed.includes(item.id)
    ) {
      return;
    }

    const ids = [...(state.started ?? []), item.id];

    checkpoint.save({ ...state, started: ids }, () =>
      ctx.emit("tool.started", tool),
    );

    state.started = ids;
  };

  const completed = (item: NativeItem) => {
    if (item.type === "userMessage" && item.clientId) {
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
        const tool = nativeTool(item);

        if (tool && !state.started?.includes(item.id)) {
          ctx.emit("tool.started", tool);
        }

        if (item.type === "contextCompaction") {
          ctx.emit("agent.compacted", counts ? { tokens: counts } : {});
        } else {
          recordNativeItem(ctx, item, fullEvents);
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
    notify(method: string, params: Record<string, unknown>) {
      if (method === "thread/tokenUsage/updated") {
        contextTokens = recordUsage(ctx, state, params.tokenUsage, compacting);
        compacting = undefined;
      } else if (method === "item/started") {
        started(nativeItem.parse(params.item));
      } else if (method === "item/completed") {
        completed(nativeItem.parse(params.item));
      } else if (
        method === "item/agentMessage/delta" &&
        typeof params.itemId === "string" &&
        typeof params.delta === "string" &&
        !state.observed.includes(params.itemId)
      ) {
        ctx.delta(params.itemId, params.delta);
      }
    },
  };
}
