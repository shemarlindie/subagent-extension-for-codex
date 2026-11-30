import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { nativeItem, type NativeItem } from "../runtime/native-history.ts";
import type { ExecutionState } from "../runtime/task-server.ts";
import { nativeTool, recordNativeItem } from "./items.ts";

/** Keep the same item identity for live activity and the final history reconciliation. */
export function turnActivity(
  ctx: RunContext,
  state: ExecutionState,
  fullEvents: boolean,
) {
  const checkpoint = ctx.execution;
  if (!checkpoint) throw new Error("Missing execution checkpoint.");

  const started = (item: NativeItem) => {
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

    checkpoint.save({ ...state, observed, started: remaining }, () => {
      const tool = nativeTool(item);

      if (tool && !state.started?.includes(item.id)) {
        ctx.emit("tool.started", tool);
      }

      recordNativeItem(ctx, item, fullEvents);
    });

    state.observed = observed;
    state.started = remaining;
  };

  return {
    completed,
    notify(method: string, params: Record<string, unknown>) {
      if (method === "item/started") {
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
