import { compareActivityTime } from "../../../../../core/shared/tasks/activity/activity-tail.ts";
import type { ChatItem } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { responseOutcome } from "../chat-model.ts";

/** Anchor each turn's entries when its first child finishes, before the parent reply. */
export function childTurns(items: ChatItem[], latestTurn?: number) {
  const turns = new Map<
    number,
    { agents: [ChatChild, ...ChatChild[]]; start: number }
  >();

  const endings = new Map<number, number>();
  let previous = -1;

  for (const [index, item] of items.entries()) {
    if (item.kind === "child") {
      const group = turns.get(item.turn);
      if (group) group.agents.push(item);
      else turns.set(item.turn, { agents: [item], start: index });
      continue;
    }

    if (item.kind === "message" && item.message.kind === "reply") {
      endings.set(item.message.turn, index);
    } else if (item.kind === "outcome" && !endings.has(item.turn)) {
      endings.set(
        item.turn,
        responseOutcome(items[previous], item) ? previous : index,
      );
    }

    previous = index;
  }

  if (!turns.size) return { timeline: items, turns };
  const before = new Map<number, ChatChild[]>();

  for (const [turn, { agents, start }] of turns) {
    const end =
      endings.get(turn) ?? (turn === latestTurn ? items.length : start);

    const index = historyPosition(items, agents, start, end);
    const anchors = before.get(index);
    if (anchors) anchors.push(agents[0]);
    else before.set(index, [agents[0]]);
  }

  const timeline: ChatItem[] = [];

  for (const [index, item] of items.entries()) {
    timeline.push(...(before.get(index) ?? []));
    if (item.kind !== "child") timeline.push(item);
  }

  timeline.push(...(before.get(items.length) ?? []));

  return { timeline, turns };
}

/** Keep streamed parent text below the results that preceded it. */
function historyPosition(
  items: ChatItem[],
  agents: ChatChild[],
  start: number,
  end: number,
) {
  const firstEnd = Math.min(
    ...agents.map((child) => child.ended_event_id ?? Infinity),
  );

  for (let index = start; index < end; index++) {
    const item = items[index];
    if (item && item.kind !== "child" && item.event_id > firstEnd) return index;
  }

  return end;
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
