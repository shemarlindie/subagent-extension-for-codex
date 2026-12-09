import type { ChatItem } from "./chat.ts";

/** The fewest items a page of Chat holds, unless it reaches the request. */
const CHAT_PAGE_SIZE = 50;

/** What a view asks of Chat, besides the task. */
export type ChatWindowArgs = {
  /** The last event read. Only items updated after it return. */
  after: number;
  /** The first item the panel holds. Nothing before it returns. */
  from?: string;
  /** Also return the page before `from`. */
  older?: boolean;
  /** On the first read, the newest event the user had read of an unread task. */
  unreadThrough?: number;
};

/** The part of Chat a view returns. */
export type ChatWindow = {
  items: ChatItem[];
  /** The page before the panel's first item, in full, when asked for. */
  earlier?: ChatItem[];
  /** Items remain before what this read returned. */
  older?: true;
};

/**
 * The start of the turn holding `index`: the item after the last turn outcome
 * before it, or the request.
 */
function turnStart(items: ChatItem[], index: number) {
  let start = Math.max(0, index);
  while (start > 0 && items[start - 1]?.kind !== "outcome") start--;

  return start;
}

/** The page that ends before `end`, starting at a turn. */
const pageStart = (items: ChatItem[], end: number) =>
  turnStart(items, end - CHAT_PAGE_SIZE);

/**
 * The part of a task's Chat, `items`, that a view returns. The first read
 * (cursor 0) returns the latest page, reaching back to an unread task's first
 * unread item so Chat can open at its New divider. Later reads return only
 * items from the panel's first, so an update to an item the panel hasn't
 * loaded never lands at its end, and `older` adds the page before it at its
 * current version. Pages start at a turn, so a turn's messages, outcome and
 * children load together, and a reply that moves within its turn never moves
 * across a page.
 */
export function chatWindow(
  items: ChatItem[],
  { after, from, older, unreadThrough }: ChatWindowArgs,
): ChatWindow {
  let start = 0;

  if (from !== undefined) {
    start = turnStart(
      items,
      items.findIndex((item) => item.id === from),
    );
  } else if (after === 0) {
    start = pageStart(items, items.length);

    const unread =
      unreadThrough === undefined
        ? -1
        : items.findIndex((item) => item.event_id > unreadThrough);

    if (unread >= 0) start = Math.min(start, turnStart(items, unread));
  }

  const shown = items
    .slice(start)
    .filter((item) => after === 0 || item.event_id > after);

  const first = older && start > 0 ? pageStart(items, start) : start;

  return {
    items: shown,
    ...(first < start && { earlier: items.slice(first, start) }),
    ...(first > 0 && { older: true as const }),
  };
}
