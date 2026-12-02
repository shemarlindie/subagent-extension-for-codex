import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, readFile, realpath } from "node:fs/promises";
import { delimiter, isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { serviceEnv } from "../tests/support/service.ts";

export const exec = promisify(execFile);

/** Exercise the package through the same stdio entry the host launches. */
export async function connect(pkg, service, cwd) {
  const env = serviceEnv(service, {
    SUBAGENT_PLATFORM_LIVE_VERIFY:
      process.env.SUBAGENT_PLATFORM_LIVE_VERIFY ?? "",
  });

  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;

  // npm prepends checkout binaries when invoking scripts.
  env.PATH = env.PATH.split(delimiter)
    .filter(
      (dir) =>
        isAbsolute(dir) &&
        !dir.startsWith(process.cwd() + sep) &&
        dir !== process.cwd(),
    )
    .join(delimiter);

  const client = new Client({ name: "package-qualification", version: "1" });

  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(pkg, "dist/stdio.js")],
      env,
      cwd,
      stderr: "inherit",
    }),
  );

  return client;
}

export async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(name + ": " + result.content[0]?.text);

  return (
    result.structuredContent?.result ??
    JSON.parse(result.content[0].text).result
  );
}

/** User-only controls on the disposable service, including worktree cleanup. */
export async function panel(service, name, args) {
  const token = (
    await readFile(join(service.data, "admin-token"), "utf8")
  ).trim();

  const res = await fetch(
    "http://127.0.0.1:" + service.port + "/api/user-tools/" + name,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "X-Subagent-Extension-For-Codex": "1",
      },
      body: JSON.stringify(args),
    },
  );

  const body = await res.json();

  if (!res.ok || body.error) {
    throw new Error(
      name + ": " + (body.error?.message ?? body.error ?? res.status),
    );
  }

  return body.result;
}

export async function until(description, check) {
  const end = Date.now() + 150_000;

  do {
    const result = await check();
    if (result) return result;
    await delay(200);
  } while (Date.now() < end);

  throw new Error("Timed out waiting for " + description);
}

export function completed(client, id, turn) {
  return until("turn " + turn + " to complete", async () => {
    const task = await call(client, "get_task", { task_id: id });
    if (task.turn < turn) return;

    if (["interrupted", "failed", "waiting"].includes(task.status)) {
      throw new Error(
        "Turn " +
          turn +
          " " +
          task.status +
          ": " +
          (task.error ?? task.pending_input?.tool ?? ""),
      );
    }

    return task.status === "completed" && task;
  });
}

export async function project(root, git) {
  const dir = join(root, git ? "repository" : "folder");
  await mkdir(dir);

  if (git) {
    await exec("git", ["init", "-q", dir]);

    await exec("git", [
      "-C",
      dir,
      "-c",
      "user.name=Qualification",
      "-c",
      "user.email=qualification@example.invalid",
      "-c",
      "commit.gpgSign=false",
      "commit",
      "-qm",
      "Fixture",
      "--allow-empty",
    ]);
  }

  return dir;
}

/** Identify the selected installation, including the service launched by the proxy. */
export async function checkPackage(pkg, service) {
  assert.ok(
    relative(process.cwd(), await realpath(pkg)).startsWith(".." + sep),
    "Extract outside the checkout",
  );

  await assert.rejects(access(join(pkg, "node_modules")), { code: "ENOENT" });
  const about = await panel(service, "app_get_about", {});
  assert.equal(about.installation, "package");

  const info = JSON.parse(
    await readFile(join(service.data, "service.json"), "utf8"),
  );

  assert.equal(await realpath(info.installRoot), pkg);

  return about.build;
}
