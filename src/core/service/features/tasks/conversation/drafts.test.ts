import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

import { test } from "vitest";

import { type DraftUpdate } from "../../../../shared/tasks/conversation/drafts.ts";
import { Drafts } from "./drafts.ts";

test("drafts grow by deltas, start over for another message and publish each change", () => {
  const bus = new EventEmitter();
  const updates: [DraftUpdate, string][] = [];
  bus.on("draft", (update, owner) => updates.push([update, owner]));
  const drafts = new Drafts(bus);

  drafts.append("alice", "t1", "m1", "Hel");
  drafts.append("alice", "t1", "m1", "lo");
  assert.deepEqual(drafts.get("t1"), { message_id: "m1", text: "Hello" });
  drafts.append("bob", "t2", "m9", "Other");

  assert.deepEqual(drafts.forOwner("alice"), [
    { task_id: "t1", message_id: "m1", text: "Hello" },
  ]);

  // Another message's clear leaves the draft; its own clears it.
  drafts.clear("t1", "m0");
  assert.ok(drafts.get("t1"));
  drafts.append("alice", "t1", "m2", "Next");
  drafts.clear("t1", "m2");
  assert.equal(drafts.get("t1"), undefined);

  assert.deepEqual(updates, [
    [{ task_id: "t1", message_id: "m1", offset: 0, text: "Hel" }, "alice"],
    [{ task_id: "t1", message_id: "m1", offset: 3, text: "lo" }, "alice"],
    [{ task_id: "t2", message_id: "m9", offset: 0, text: "Other" }, "bob"],
    [{ task_id: "t1", message_id: "m2", offset: 0, text: "Next" }, "alice"],
    [{ task_id: "t1", message_id: "m2", cleared: true }, "alice"],
  ]);
});
