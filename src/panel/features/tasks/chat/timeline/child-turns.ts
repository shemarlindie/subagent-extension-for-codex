import { compareActivityTime } from "../../../../../core/shared/tasks/activity/activity-tail.ts";
import type { ChatItem } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { responseOutcome, type TimelineItem } from "../chat-model.ts";

/** Place each child at its finish marker or the end of its parent turn. */
export function childTurns(
  items: ChatItem[],
  latestTurn?: number,
  activeTurn?: number,
) {
  const parents: ChatItem[] = [];
  const endings = new Map<number, number>();
  const children: { child: ChatChild; first: number }[] = [];

  for (const item of items) {
    if (item.kind === "child") {
      children.push({ child: item, first: parents.length });
      continue;
    }

    if (item.kind === "message" && item.message.kind === "reply") {
      endings.set(item.message.turn, parents.length);
    } else if (item.kind === "outcome" && !endings.has(item.turn)) {
      endings.set(
        item.turn,
        responseOutcome(parents.at(-1), item)
          ? parents.length - 1
          : parents.length,
      );
    }

    parents.push(item);
  }

  const pinned: ChatChild[] = [];
  const entries: { index: number; order: number; item: TimelineItem }[] = [];

  for (const { child, first } of children) {
    const end =
      endings.get(child.turn) ??
      (child.turn === latestTurn ? parents.length : first);

    function place(item: TimelineItem, order: number) {
      let index = first;

      while (index < end && (parents[index]?.event_id ?? Infinity) <= order) {
        index++;
      }

      entries.push({ index: Math.min(index, end), order, item });
    }

    if (child.start) {
      place(
        {
          kind: "child-start",
          id: `start_${child.id}`,
          name: child.name,
          ...child.start,
        },
        child.start.event_id,
      );
    }

    if (
      child.turn === activeTurn &&
      child.lifecycle !== "completed" &&
      child.lifecycle !== "interrupted"
    ) {
      pinned.push(child);
    } else {
      // A start recovered after the finish still belongs above its own result.
      place(
        child,
        Math.max(child.start?.event_id ?? 0, child.ended_event_id ?? Infinity),
      );
    }
  }

  const timeline: TimelineItem[] = [...parents];
  entries.sort((a, b) => a.index - b.index || a.order - b.order);

  // Insert backwards so entries with the same anchor keep their delivery order.
  for (const { index, item } of entries.reverse()) {
    timeline.splice(index, 0, item);
  }

  return { timeline, pinned };
}

export function childStatus(child: ChatChild, active: boolean) {
  if (child.lifecycle === "completed") return "Finished";
  if (child.lifecycle === "interrupted") return "Interrupted";
  if (!active) return "Outcome not reported";

  return child.lifecycle === "started" ? "Running" : "Activity observed";
}

/** Summarize the children still pinned above the composer. */
export function groupStatus(agents: ChatChild[]) {
  const counts = new Map<string, number>();

  for (const child of agents) {
    const status = childStatus(child, true).toLowerCase();
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  return [...counts].map(([status, n]) => `${n} ${status}`).join(" · ");
}

/** Follow the most recent native action, including after delayed replay. */
function latestChild(agents: ChatChild[]) {
  let latest: ChatChild | undefined;

  for (const child of agents) {
    const action = child.rows.at(-1);
    const previous = latest?.rows.at(-1);

    if (action && (!previous || compareActivityTime(action, previous) > 0)) {
      latest = child;
    }
  }

  return latest;
}

/** Keep the open child's action in view while its siblings report new work. */
export function childPreview(agents: ChatChild[], selected?: string) {
  const child =
    agents.find((item) => item.id === selected) ?? latestChild(agents);

  const action = child?.rows.at(-1);

  return child && action && `${child.name} · ${action.text}`;
}
