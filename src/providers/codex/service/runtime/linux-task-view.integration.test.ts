import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { linuxTaskView } from "./linux-task-view.ts";

it("binds a new task's attachment folder and refuses a replacement pointing at a peer", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "codex-view-")));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const data = join(root, "state");
  const alias = join(root, "linked-state");
  const attachments = join(data, "attachments", "own");
  const peer = join(data, "attachments", "peer");
  const socket = join(data, "codex-workers", "owner");
  const workspace = join(data, "worktrees", "mine");

  await Promise.all(
    [peer, socket, workspace].map((dir) => mkdir(dir, { recursive: true })),
  );

  await symlink(data, alias);

  const files = {
    data: alias,
    attachments: join(alias, "attachments/own"),
    taskId: "own",
    worktree: true,
  };

  const view = (cwd = workspace, worktree = true) =>
    linuxTaskView({ ...files, worktree }, cwd, join(socket, "worker.sock"));

  const args = await view();

  expect(
    args.slice(args.indexOf("--tmpfs"), args.indexOf("--remount-ro")),
  ).toEqual([
    "--tmpfs",
    data,
    "--ro-bind",
    attachments,
    attachments,
    "--bind",
    workspace,
    workspace,
    "--bind",
    socket,
    socket,
  ]);

  expect(await view(root, false)).not.toContain(workspace);
  await expect(view(root)).rejects.toThrow("outside the managed worktrees");
  await rm(socket, { recursive: true });
  await symlink(peer, socket);
  await expect(view()).rejects.toThrow("socket folder is linked");
  await rm(attachments, { recursive: true });
  await symlink(peer, attachments);
  await expect(view()).rejects.toThrow("attachment folder is linked");
});
