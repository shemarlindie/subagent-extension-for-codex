import { compareActivityTime } from "../../../../../core/shared/tasks/activity/activity-tail.ts";
import type { ChatItem } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { responseOutcome } from "../chat-model.ts";

/** Keep one stable item for each turn's agents. The card precedes its reply or outcome. */
export function childTurns(items: ChatItem[]) {
  const turns = new Map<number, [ChatChild, ...ChatChild[]]>();
  const endings = new Map<number, ChatItem>();

  let previous: ChatItem | undefined;

  for (const item of items) {
    if (item.kind === "child") {
      const children = turns.get(item.turn);
      if (children) children.push(item);
      else turns.set(item.turn, [item]);
      continue;
    }

    if (item.kind === "message" && item.message.kind === "reply") {
      endings.set(item.message.turn, item);
    } else if (item.kind === "outcome" && !endings.has(item.turn)) {
      endings.set(
        item.turn,
        previous && responseOutcome(previous, item) ? previous : item,
      );
    }

    previous = item;
  }

  if (!turns.size) return { timeline: items, turns };

  const before = new Map<ChatItem, ChatChild>();

  for (const [turn, agents] of turns) {
    const ending = endings.get(turn);
    if (ending) before.set(ending, agents[0]);
  }

  const timeline = items.flatMap((item): ChatItem[] => {
    const anchor = before.get(item);
    if (anchor) return [anchor, item];
    if (item.kind !== "child") return [item];
    const agents = turns.get(item.turn);

    return agents?.[0] === item && !endings.has(item.turn) ? [item] : [];
  });

  return { timeline, turns };
}

export function childStatus(child: ChatChild, active: boolean) {
  if (child.lifecycle === "completed") return "Finished";
  if (child.lifecycle === "interrupted") return "Interrupted";
  if (!active) return "Outcome not reported";

  return child.lifecycle === "started" ? "Running" : "Activity observed";
}

/** Omit finished children from the summary while others are running. */
export function groupStatus(agents: ChatChild[], active: boolean) {
  const counts = new Map<string, number>();

  for (const child of agents) {
    const status = childStatus(child, active).toLowerCase();
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  if (counts.size > 1 && counts.has("running")) counts.delete("finished");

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
export function childPreview(
  agents: [ChatChild, ...ChatChild[]],
  selected?: string,
) {
  const [first] = agents;

  if (agents.length === 1) {
    if (first.lifecycle === "completed" || first.lifecycle === "interrupted") {
      return;
    }

    return first.rows.at(-1)?.text;
  }

  const child =
    agents.find((item) => item.id === selected) ?? latestChild(agents);

  const action = child?.rows.at(-1);

  return child && action && `${child.name} · ${action.text}`;
}
