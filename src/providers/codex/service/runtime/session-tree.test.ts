import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import { task } from "../../../../../dev/service/fixture-provider-test-helpers.ts";
import { NativeRequestError } from "./app-server-client.ts";
import { childResult } from "./child-result.ts";
import { deleteSessionTree, sessionTree } from "./session-tree.ts";

test("subtree verification follows archived parents and every cursor before it accepts a child", async () => {
  const root = randomUUID();
  const parent = randomUUID();
  const leaf = randomUUID();
  const home = "/codex";

  const path = (id: string) =>
    join(home, "sessions", "rollout-" + id + ".jsonl");

  const target = {
    ...task(),
    provider_options: { codex: { effective: { home } } },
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
    home,
    reportedHome: home,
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

  const preview = await sessionTree(client, target);

  expect(preview.tree.children).toEqual(
    [leaf, parent, ...siblings.map((child) => child.id)].sort(),
  );

  nativeParent = root;

  await expect(sessionTree(client, target)).rejects.toThrow(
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
    provider_options: { codex: { effective: { home } } },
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
    home,
    reportedHome: home,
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

  const partial = await sessionTree(client, target);
  expect(partial.tree.absent).toBeUndefined();
  expect(partial.version).not.toBe(target.session_deletion_version);
  indexed = false;
  const absent = await sessionTree(client, target);
  expect(absent.tree.absent).toBe(true);
  expect(absent.version).not.toBe(partial.version);
  visible = false;

  await expect(sessionTree(client, target)).rejects.toThrow(
    /verify its absence/,
  );

  target.session_deletion_version = "unreadable";

  await expect(sessionTree(client, target)).rejects.toThrow(
    /thread not loaded/,
  );
});

test("child lookup only reads the requested completed turn of a verified descendant", async () => {
  const root = randomUUID();
  const child = randomUUID();
  const turn = randomUUID();
  const pending = randomUUID();
  const home = "/codex";
  const path = (id: string) => join(home, "sessions", id + ".jsonl");

  const target = {
    ...task(),
    provider_options: { codex: { effective: { home } } },
    session_id: root,
    session_state_ref: path(root),
  };

  const calls: string[] = [];

  const client = {
    home,
    reportedHome: home,
    async request(method: string, params: Record<string, unknown>) {
      calls.push(method);

      switch (method) {
        case "thread/read":
          return {
            thread: {
              id: root,
              parentThreadId: null,
              path: path(root),
              cwd: target.repository,
            },
          };
        case "thread/list":
          expect(params.ancestorThreadId).toBe(root);

          return {
            data: params.archived
              ? []
              : [
                  {
                    id: child,
                    path: path(child),
                    parentThreadId: root,
                    source: {
                      subAgent: { thread_spawn: { parent_thread_id: root } },
                    },
                  },
                ],
            nextCursor: null,
          };
        case "thread/turns/list":
          expect(params.threadId).toBe(child);

          return {
            data: [
              { id: pending, status: "inProgress" },
              { id: turn, status: "completed" },
            ],
            nextCursor: null,
          };
        case "thread/items/list":
          expect(params).toMatchObject({ threadId: child, turnId: turn });

          return {
            data: [
              {
                turnId: turn,
                item: {
                  id: "answer",
                  type: "agentMessage",
                  phase: "final_answer",
                  text: "exact answer",
                },
              },
            ],
            nextCursor: null,
          };
        default:
          throw new Error("Unexpected native request: " + method);
      }
    },
  };

  const lookup = (args: Record<string, string>) =>
    childResult(client, target, args);

  expect((await lookup({ thread_id: randomUUID() })).success).toBe(false);
  expect(calls).not.toContain("thread/turns/list");
  expect((await lookup({ thread_id: child })).success).toBe(false);
  expect(calls).not.toContain("thread/items/list");

  expect(await lookup({ thread_id: child, turn_id: turn })).toEqual({
    success: true,
    contentItems: [{ type: "inputText", text: "exact answer" }],
  });
});

test("deleting a session tree removes its generated images and keeps other threads' images", async () => {
  const [root, child, other] = [randomUUID(), randomUUID(), randomUUID()];
  const home = await realpath(await mkdtemp(join(tmpdir(), "codex-home-")));
  onTestFinished(() => rm(home, { recursive: true, force: true }));
  const path = (id: string) => join(home, "sessions", id + ".jsonl");
  const images = (id: string) => join(home, "generated_images", id);

  for (const id of [root, child, other]) {
    await mkdir(images(id), { recursive: true });
    await writeFile(join(images(id), "image.png"), "image");
  }

  const target = {
    ...task(),
    provider_options: { codex: { effective: { home } } },
    session_id: root,
    session_state_ref: path(root),
  };

  const client: Parameters<typeof deleteSessionTree>[0] = {
    home,
    reportedHome: home,
    async request(method: string, params: Record<string, unknown>) {
      if (method === "thread/read") {
        return {
          thread: {
            id: root,
            parentThreadId: null,
            path: path(root),
            cwd: target.repository,
          },
        };
      }

      if (method === "thread/delete") {
        queueMicrotask(() => {
          for (const threadId of [root, child]) {
            client.onNotification?.("thread/deleted", { threadId });
          }
        });

        return {};
      }

      const row = {
        id: child,
        path: path(child),
        parentThreadId: root,
        source: { subAgent: { thread_spawn: { parent_thread_id: root } } },
      };

      return { data: params.archived ? [] : [row], nextCursor: null };
    },
  };

  const { version } = await sessionTree(client, target);
  await deleteSessionTree(client, target, version);

  expect(existsSync(images(root))).toBe(false);
  expect(existsSync(images(child))).toBe(false);
  expect(existsSync(images(other))).toBe(true);
});
