import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  access,
  readdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import { call, completed, panel, until } from "./live-codex-package.mjs";
import { signalServer, taskServer } from "./live-codex-servers.mjs";

export const model = "gpt-6-luna";

async function start({ client, repository }, description, workspace_strategy) {
  const task = await call(client, "start_task", {
    provider: "codex",
    model,
    reasoning_effort: "low",
    repository,
    workspace_strategy,
    description,
    budget: { max_runtime_minutes: 4 },
  });

  assert.equal(task.provider, "codex");

  return task.id;
}

async function follow(client, task_id, message, turn) {
  await call(client, "send_message", { task_id, message });

  return completed(client, task_id, turn);
}

export async function command(context) {
  const { client, repository, service } = context;

  const id = await start(
    context,
    "Check the package\n\nReply exactly PACKAGE_READY. Use no tools.",
    "current_repo",
  );

  await until("task socket", () => taskServer(service, id));
  const first = await completed(client, id, 1);
  assert.equal(first.workspace, repository);
  assert.equal(first.reply.text.trim(), "PACKAGE_READY");
  assert.ok(first.session_id);
  const codex = first.provider_options.codex;
  assert.equal(codex.effective.model, model);
  assert.equal(codex.effective.effort, "low");
  assert.ok(codex.token_usage.total.totalTokens > 0);

  const { commands } = await panel(service, "app_list_commands", {
    task_id: id,
  });

  assert.ok(commands.some((item) => item.name === "compact"));
  const second = await follow(client, id, "/compact", 2);
  assert.equal(second.session_id, first.session_id);
  const events = await call(client, "list_events", { task_id: id });
  assert.ok(events.some((event) => event.type === "agent.compacted"));
  await sessionLifecycle(service, second);
}

/** Verify native archive and removal only for the root created by this scenario. */
async function sessionLifecycle(service, task) {
  const task_ids = [task.id];
  const recorded = task.session_state_ref;
  assert.ok(basename(recorded).endsWith(task.session_id + ".jsonl"));

  const archivedPath = join(
    homedir(),
    ".codex",
    "archived_sessions",
    basename(recorded),
  );

  for (const archived of [true, false]) {
    const changed = await panel(service, "app_set_tasks_archived", {
      task_ids,
      archived,
    });

    assert.deepEqual(changed.task_ids, task_ids);

    await until(archived ? "native archive" : "native unarchive", () =>
      stat(archived ? archivedPath : recorded).then(
        (file) => file.isFile(),
        (error) => {
          if (error.code === "ENOENT") return false;
          throw error;
        },
      ),
    );
  }

  await deleteSession(service, task);
}

async function deleteSession(service, task, children = []) {
  const selection = { task_ids: [task.id], delete_agent_task: true };
  const preview = await panel(service, "app_preview_task_deletion", selection);
  assert.equal(preview.tasks.length, 1);
  assert.equal(preview.tasks[0].id, task.id);
  assert.equal(preview.tasks[0].session?.tree?.root, task.session_id);
  assert.deepEqual(preview.tasks[0].session.tree.children, children);
  assert.ok(preview.confirmation);

  const removed = await panel(service, "app_delete_tasks", {
    ...selection,
    confirmation: preview.confirmation,
  });

  assert.equal(removed.status, "deleted");
  await assert.rejects(access(task.session_state_ref), { code: "ENOENT" });
}

export async function folder(context) {
  const id = await start(
    { ...context, repository: context.folder },
    "Check the plain folder\n\nReply exactly FOLDER_READY. Use no tools.",
    "current_repo",
  );

  const task = await completed(context.client, id, 1);
  assert.equal(task.workspace, context.folder);
  assert.equal(task.no_git, true);
  assert.equal(task.reply.text.trim(), "FOLDER_READY");
  await deleteSession(context.service, task);
}

/** Check that a researcher can read its worktree and an attachment added on a later turn. */
export async function reads({ client, service, repository }) {
  const { id } = await call(client, "start_task", {
    provider: "codex",
    model,
    reasoning_effort: "low",
    worker_profile: "researcher",
    workspace_strategy: "worktree",
    repository,
    budget: { max_runtime_minutes: 4 },
    description: "Check Linux read access\n\nReply READY without using tools.",
  });

  const first = await completed(client, id, 1);
  assert.ok(first.branch && first.workspace && first.session_id);
  const file = join(first.workspace, "qualification.txt");
  const workspaceValue = randomUUID();
  const attachmentValue = randomUUID();
  await writeFile(file, workspaceValue + "\n", { flag: "wx" });

  await call(client, "send_message", {
    task_id: id,
    message:
      "Read qualification.txt in your worktree and the supplied text attachment. Reply with just their contents in that order, one per line. If a file is inaccessible, use UNREADABLE for that line.",
    attachments: [
      {
        source: "inline",
        format: "text",
        text: attachmentValue + "\n",
        summary: "The second value for the read check.",
      },
    ],
  });

  const task = await completed(client, id, 2);
  const actual = task.reply.text.trim().split(/\s+/);
  await unlink(file);

  assert.equal(
    (await panel(service, "app_remove_worktree", { task_id: id })).status,
    "removed",
  );

  await deleteSession(service, task);

  assert.deepEqual(
    {
      worktree: actual[0] === workspaceValue,
      attachment: actual[1] === attachmentValue,
      values: actual.length,
    },
    { worktree: true, attachment: true, values: 2 },
  );
}

export async function children(context) {
  const { client, service } = context;

  const uuidCommand =
    process.platform === "linux"
      ? "cat /proc/sys/kernel/random/uuid"
      : "uuidgen";

  const id = await start(
    context,
    `Delegate a delayed answer\n\nSpawn exactly one native child. Tell it to run \`sleep 20 && ${uuidCommand}\` in its shell, then return ONLY the UUID as its final answer. Do not wait, close the child, or run commands yourself. Immediately reply exactly ROOT_READY.`,
    "worktree",
  );

  const args = { task_id: id };

  const root = await until("root reply", async () => {
    const task = await call(client, "get_task", args);
    if (task.reply?.turn === 1) return task;

    if (["waiting", "failed", "interrupted"].includes(task.status)) {
      throw new Error(task.error ?? task.status);
    }
  });

  assert.equal(root.reply.text.trim(), "ROOT_READY");
  assert.ok(root.branch && root.session_id);

  await assert.rejects(
    panel(service, "app_remove_worktree", args),
    /Wait until the task stops/,
  );

  await access(root.workspace);
  const events = () => call(client, "list_events", args);

  const isAnswer = (event) =>
    event.type === "agent.message" &&
    event.data.agent_origin &&
    event.data.phase === "final_answer";

  assert.ok(
    !(await events()).some(isAnswer),
    "Child already finished before the observed root reply",
  );

  const answer = await until("attributed child answer", async () =>
    (await events()).find(isAnswer),
  );

  const uuid = answer.data.text.trim();
  assert.match(uuid, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);

  await until(
    "idle server retirement",
    async () =>
      (await readdir(join(service.data, "codex-workers"))).length === 0,
  );

  const resumed = await follow(
    client,
    id,
    "Use subx_child_result to list your children, then read the child's saved answer. Reply with that exact UUID alone.",
    2,
  );

  assert.equal(resumed.session_id, root.session_id);
  assert.equal(resumed.reply.text.trim(), uuid);

  assert.equal(
    (await panel(service, "app_remove_worktree", args)).status,
    "removed",
  );

  await assert.rejects(access(root.workspace), { code: "ENOENT" });
  await deleteSession(service, resumed, [answer.data.agent_origin.thread_id]);
}

export async function crash(context) {
  const { client, service } = context;

  const id = await start(
    context,
    "Wait in a disposable worktree\n\nRun sleep 12 in the shell, then reply DONE.",
    "worktree",
  );

  const args = { task_id: id };

  await until("native command start", async () =>
    (await call(client, "list_events", args)).some(
      (e) => e.type === "tool.started" && e.data.name === "Shell",
    ),
  );

  const task = await call(client, "get_task", args);
  const server = await taskServer(service, id);
  assert.ok(server && task.workspace && task.branch);
  const marker = join(task.workspace, "qualification.txt");
  await writeFile(marker, "keep until confirmed", { flag: "wx" });

  assert.ok(signalServer(server.pid, server.endpoint, "SIGKILL"));

  const failed = await until("execution loss", async () => {
    const current = await call(client, "get_task", args);

    return current.error_code === "execution_lost" && current;
  });

  const remove = (options) =>
    panel(service, "app_remove_worktree", { ...args, ...options });

  const confirmation = await remove({});
  assert.equal(confirmation.status, "confirmation_required");
  assert.equal(confirmation.crash_turn, failed.turn);
  const crash_turn = confirmation.crash_turn;
  const dirty = await remove({ crash_turn });
  assert.equal(dirty.status, "uncommitted");
  assert.ok(dirty.changes_version);
  assert.equal(await readFile(marker, "utf8"), "keep until confirmed");

  assert.equal(
    (
      await remove({
        crash_turn,
        force: true,
        changes_version: dirty.changes_version,
      })
    ).status,
    "removed",
  );

  await assert.rejects(access(task.workspace), { code: "ENOENT" });
  await deleteSession(service, failed);
}
