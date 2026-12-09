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

test("an unread task opens a page from its first unread item and loads newer pages a turn-aligned page at a time", () => {
  const all = conversation();

  // Item 11, the first unread, is in turn 3, which starts at 9. The page
  // reaches item 58, in turn 15, which ends at 60.
  const first = chatWindow(all, { after: 0, unreadThrough: 10 });
  assert.deepEqual(ids(first.items), ids(all.slice(9, 61)));
  assert.equal(first.older, true);
  assert.equal(first.newer, true);

  const read = { after: 120, from: "t3.0", newer: true };
  const second = chatWindow(all, { ...read, to: "turn_15" });
  assert.deepEqual(ids(second.items), []);
  assert.deepEqual(ids(second.later), ids(all.slice(61, 113)));
  assert.equal(second.newer, true);

  const last = chatWindow(all, { ...read, to: "turn_28" });
  assert.deepEqual(ids(last.later), ids(all.slice(113)));
  assert.equal(last.newer, undefined);

  // Unread items within the latest page open it as usual.
  const recent = chatWindow(all, { after: 0, unreadThrough: 100 });
  assert.deepEqual(ids(recent.items), ids(all.slice(69)));
  assert.equal(recent.newer, undefined);
});

test("while newer items remain, reads leave out updates and new items after the panel's last, until their page loads", () => {
  const all = conversation();
  const updated = note("t20.0", 121);
  all[77] = updated;
  all.push(note("new", 122));
  const read = { after: 120, from: "t3.0", to: "turn_15" };

  const quiet = chatWindow(all, read);
  assert.deepEqual(ids(quiet.items), []);
  assert.equal(quiet.newer, true);

  // Item 77 is on the page from 61 to 113, and the new item on the last.
  assert.equal(chatWindow(all, { ...read, newer: true }).later?.[16], updated);
  const last = chatWindow(all, { ...read, to: "turn_28", newer: true });
  assert.equal(last.later?.at(-1)?.id, "new");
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
