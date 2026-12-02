import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { runtimeReads } from "../src/providers/codex/service/configuration/executable.ts";
import { launchSettings } from "../src/providers/codex/service/configuration/launch-settings.ts";
import { checkLinuxTaskView } from "../src/providers/codex/service/runtime/linux-task-view.ts";
import { TaskServer } from "../src/providers/codex/service/runtime/task-server.ts";
import { extractPackage } from "../tests/support/packed-package.ts";
import { freePort, stopService } from "../tests/support/service.ts";
import { call, checkPackage, connect } from "./live-codex-package.mjs";

// A short socket path works on both platforms. The disposable home starts signed out.
const root = await realpath(await mkdtemp(join(homedir(), "xp-")));
process.env.HOME = root;
process.env.CODEX_HOME = join(root, ".codex");
const service = { data: join(root, "data"), port: await freePort() };
let client;

try {
  await mkdir(process.env.CODEX_HOME);
  const { pkg } = await extractPackage(root);
  client = await connect(pkg, service, root);
  const workers = await call(client, "list_workers", { catalog: "omit" });
  const { readiness } = workers.find((worker) => worker.provider === "codex");
  assert.equal(readiness.ready, false);
  assert.match(readiness.message, /codex login/i);
  assert.equal(readiness.details.version, "0.172.0");
  const build = await checkPackage(pkg, service);
  assert.equal(build.commit, process.env.GITHUB_SHA ?? build.commit);

  console.log(
    "Extracted package reached signed-out readiness",
    process.platform,
    process.arch,
    build.commit,
  );

  await exerciseServer(readiness.details.executable);
} finally {
  await client?.close();

  await stopService(service).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });

  await rm(root, { recursive: true, force: true });
}

/** Exercise native PID verification, filesystem policy and clean shutdown without a model turn. */
async function exerciseServer(executable) {
  const linux = process.platform === "linux";
  const data = join(root, "fixtures");
  const worktree = join(data, "worktrees", "own");
  const attachments = join(data, "attachments", "own");
  const peer = join(data, "attachments", "peer");
  const sockets = join(data, "codex-workers");

  for (const folder of [worktree, attachments, peer]) {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "marker"), "ok\n");
  }

  const settings = launchSettings(executable, process.env);

  const rules = {
    ":root": "deny",
    ":minimal": "read",
    ...(await runtimeReads(executable)),
    [linux ? sockets : data]: "deny",
    [worktree]: "read",
    [attachments]: "read",
  };

  const config = Object.entries(rules)
    .map(([key, mode]) => JSON.stringify(key) + "=" + JSON.stringify(mode))
    .join(",");

  settings.args.push(
    "-c",
    'default_permissions="probe"',
    "-c",
    "permissions.probe.filesystem={" + config + "}",
  );

  if (linux) await checkLinuxTaskView(settings.env);
  const server = new TaskServer(sockets, randomUUID());

  const pid = await server.start(
    settings,
    worktree,
    linux ? { data, taskId: "own", attachments, worktree: true } : undefined,
  );

  let rpc;

  try {
    rpc = await server.connect(pid);

    const { account } = await rpc.request("account/read", {
      refreshToken: false,
    });

    assert.equal(account, null);

    const result = await rpc.request("command/exec", {
      cwd: worktree,
      command: [
        "/bin/sh",
        "-c",
        'set -eu; cat "$1" "$2"; if cat "$3" >/dev/null 2>&1; then exit 7; fi; if (echo modified >> "$2") 2>/dev/null; then exit 8; fi',
        "fixture",
        ...[worktree, attachments, peer].map((d) => join(d, "marker")),
      ],
    });

    assert.equal(result.exitCode, 0, JSON.stringify(result));
    assert.equal(result.stdout, "ok\nok\n");
  } finally {
    await server.retire(pid, rpc);
  }

  await assert.rejects(access(server.endpoint), { code: "ENOENT" });
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });

  console.log(
    "Verified native socket PID, signed-out account, own reads, peer denial, attachment write denial and process cleanup",
  );
}
