import { readFile, symlink, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, vi } from "vitest";

import {
  setup,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { codexRegistration } from "../registration.ts";
import { CodexCli } from "./executable.ts";

it("runs an explicit model after readiness expires during a catalog outage", async () => {
  const { c, dir, repo, store } = await setup();

  const fake = fileURLToPath(
    new URL(
      "../../../../../tests/support/codex-app-server.mjs",
      import.meta.url,
    ),
  );

  await symlink(fake, join(dir, "codex"));
  vi.stubEnv("PATH", dir + delimiter + process.env.PATH);
  vi.stubEnv("HOME", dir);
  const mode = join(dir, "discovery-mode");
  await writeFile(mode, "catalog outage");
  // Use the supported worker platform with the protocol fixture on every CI host.
  const cli = new CodexCli(process.env, "darwin", "arm64");
  const check = cli.status.bind(cli);
  vi.spyOn(CodexCli.prototype, "status").mockImplementation(check);
  const provider = codexRegistration.create(store, dir);
  c.providers.set("codex", provider);
  expect((await provider.readiness()).ready).toBe(true);
  const now = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => now() + 31_000);

  const input = {
    provider: "codex",
    repository: repo,
    workspace_strategy: "current_repo",
    description: "Reply OK",
    model: "first",
  };

  const task = await c.start("alice", input);

  await until(() =>
    ["completed", "failed"].includes(store.get(task.id, "alice").status),
  );

  expect(store.get(task.id, "alice")).toMatchObject({ status: "completed" });
  const calls = await readFile(mode + ".calls", "utf8");
  expect(calls).not.toContain("model/list");
  // A new task can recover immediately after a cached sign-in failure.
  await writeFile(mode, "signed-out");
  expect((await provider.readiness({ refresh: true })).ready).toBe(false);
  await writeFile(mode, "ready");

  const inherited = await c.start("alice", { ...input, model: "default" });

  await until(() =>
    ["completed", "failed"].includes(store.get(inherited.id, "alice").status),
  );

  expect(store.get(inherited.id, "alice")).toMatchObject({
    status: "completed",
    provider_options: { codex: { effective: { model: "first" } } },
  });
});
