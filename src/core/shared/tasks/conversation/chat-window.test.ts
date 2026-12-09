import assert from "node:assert/strict";

import { test } from "vitest";

import { chatWindow } from "./chat-window.ts";
import type { ChatItem } from "./chat.ts";

const note = (id: string, event_id: number): ChatItem => ({
  kind: "note",
  id,
  event_id,
  timestamp: "",
  note: "compaction",
  text: id,
});

const outcome = (turn: number, event_id: number): ChatItem => ({
  kind: "outcome",
  id: `turn_${turn}`,
  event_id,
  timestamp: "",
  turn,
  outcome: "completed",
  runtime_ms: 0,
  cost_usd: 0,
});

/**
 * The request, then 30 turns of three notes and an outcome. Item `i` has
 * event `i`, and turn `t` spans items `4t - 3` to `4t`.
 */
function conversation() {
  const items = [note("request", 0)];

  for (let turn = 1; turn <= 30; turn++) {
    for (let n = 0; n < 3; n++) {
      items.push(note(`t${turn}.${n}`, items.length));
    }

    items.push(outcome(turn, items.length));
  }

  return items;
}

const ids = (items: ChatItem[] = []) => items.map((item) => item.id);

test("Chat opens at the latest page and loads earlier ones a turn-aligned page at a time", () => {
  const all = conversation();

  // Items 71 to 120 are the last 50. Item 71 is in turn 18, which starts at 69.
  const first = chatWindow(all, { after: 0 });
  assert.deepEqual(ids(first.items), ids(all.slice(69)));
  assert.equal(first.older, true);

  // The page before 69 reaches back from 19 to the start of turn 5, at 17.
  const second = chatWindow(all, { after: 120, from: "t18.0", older: true });
  assert.deepEqual(ids(second.items), []);
  assert.deepEqual(ids(second.earlier), ids(all.slice(17, 69)));
  assert.equal(second.older, true);

  const last = chatWindow(all, { after: 120, from: "t5.0", older: true });
  assert.deepEqual(ids(last.earlier), ids(all.slice(0, 17)));
  assert.equal(last.older, undefined);

  // A first item that moved within its turn still pages from the turn's start.
  const moved = chatWindow(all, { after: 120, from: "t18.2", older: true });
  assert.deepEqual(ids(moved.earlier), ids(second.earlier));
});

test("an unread task's first read reaches back to the turn of its first unread item", () => {
  const all = conversation();

  // Item 11, the first unread, is in turn 3, which starts at 9.
  const window = chatWindow(all, { after: 0, unreadThrough: 10 });
  assert.deepEqual(ids(window.items), ids(all.slice(9)));
  assert.equal(window.older, true);
});

test("later reads leave out updates to items before the panel's first, until their page loads", () => {
  const all = conversation();
  const updated = note("t3.0", 121);
  all[9] = updated;
  all.push(note("new", 122));
  const read = { after: 120, from: "t18.0" };

  assert.deepEqual(ids(chatWindow(all, read).items), ["new"]);

  const page = chatWindow(all, { ...read, from: "t5.0", older: true });
  assert.equal(page.earlier?.[9], updated);
});
