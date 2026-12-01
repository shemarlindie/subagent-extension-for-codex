import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { expect, test } from "vitest";

import { task } from "../../../../../dev/service/fixture-provider-test-helpers.ts";
import { NativeRequestError } from "./app-server-client.ts";
import { sessionTree } from "./session-tree.ts";

test("subtree verification follows archived parents and every cursor before it accepts a child", async () => {
  const root = randomUUID();
  const parent = randomUUID();
  const leaf = randomUUID();
  const home = "/codex";

  const path = (id: string) =>
    join(home, "sessions", "rollout-" + id + ".jsonl");

  const target = {
    ...task(),
    session_id: root,
    session_state_ref: path(root),
    session_deletion_version: "unreadable",
  };

  let nativeParent = parent;

  const row = (id: string, owner: string, sourceParent: string) => ({
    id,
    path: path(id),
    parentThreadId: owner,
    source: { subAgent: { thread_spawn: { parent_thread_id: sourceParent } } },
  });

  const siblings = Array.from({ length: 100 }, () =>
    row(randomUUID(), root, root),
  );

  const client = {
    async request(method: string, params: Record<string, unknown>) {
      if (method === "thread/read") {
        return {
          thread: {
            id: root,
            path: path(root),
            cwd: target.repository,
            parentThreadId: null,
          },
        };
      }

      expect(params.ancestorThreadId).toBe(root);

      if (params.archived) {
        return { data: [row(parent, root, root)], nextCursor: null };
      }

      if (!params.cursor) return { data: siblings, nextCursor: "next" };

      return { data: [row(leaf, parent, nativeParent)], nextCursor: null };
    },
  };

  const preview = await sessionTree(client, target, home);

  expect(preview.tree.children).toEqual(
    [leaf, parent, ...siblings.map((child) => child.id)].sort(),
  );

  nativeParent = root;

  await expect(sessionTree(client, target, home)).rejects.toThrow(
    /verify every child/,
  );
});

test("a missing rollout keeps its indexed tree retryable and absence requires a visible control", async () => {
  const root = randomUUID();
  const control = randomUUID();
  const home = join("/codex-test", root);
  const path = join(home, "sessions", "rollout-" + root + ".jsonl");
  const identity = { id: root, path };

  const target = {
    ...task(),
    session_id: root,
    session_state_ref: path,
    session_deletion_version: JSON.stringify({
      root: identity,
      ref: path,
      children: [],
    }),
  };

  let indexed = true;
  let visible = true;
  const other = { id: control, path: "/control" };

  const client = {
    async request(method: string, params: Record<string, unknown>) {
      if (method === "thread/read") {
        throw new NativeRequestError(-32600, "thread not loaded: " + root);
      }

      if (params.limit === 1) return { data: [other] };
      const ids = params.includedThreadIds;
      const data = [];

      if (!params.archived && Array.isArray(ids)) {
        if (indexed && ids.includes(root)) data.push(identity);
        if (visible && ids.includes(control)) data.push(other);
      }

      return { data, nextCursor: null };
    },
  };

  const partial = await sessionTree(client, target, home);
  expect(partial.tree.absent).toBeUndefined();
  expect(partial.version).not.toBe(target.session_deletion_version);
  indexed = false;
  const absent = await sessionTree(client, target, home);
  expect(absent.tree.absent).toBe(true);
  expect(absent.version).not.toBe(partial.version);
  visible = false;

  await expect(sessionTree(client, target, home)).rejects.toThrow(
    /verify its absence/,
  );

  target.session_deletion_version = "unreadable";

  await expect(sessionTree(client, target, home)).rejects.toThrow(
    /thread not loaded/,
  );
});
