import { symlink } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { vi } from "vitest";

import {
  setup,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import type { Store } from "../../../../core/service/features/tasks/storage/store.ts";
import { codexRegistration } from "../registration.ts";
import { CodexCli } from "./executable.ts";

/** Run the registered Codex provider against a disposable native protocol fixture. */
export async function setupCodex() {
  const { c, dir, db, repo, store } = await setup();

  const fake = fileURLToPath(
    new URL(
      "../../../../../tests/support/codex-app-server.mjs",
      import.meta.url,
    ),
  );

  await symlink(fake, join(dir, "codex"));
  vi.stubEnv("PATH", dir + delimiter + process.env.PATH);
  vi.stubEnv("HOME", dir);
  vi.stubEnv("SUBAGENT_PLATFORM_LIVE_VERIFY", "1");
  const mode = join(dir, "discovery-mode");
  // Use the supported worker platform with the protocol fixture on every CI host.
  const cli = new CodexCli(process.env, "darwin", "arm64");
  const check = cli.status.bind(cli);
  vi.spyOn(CodexCli.prototype, "status").mockImplementation(check);
  const provider = codexRegistration.create(store, dir);
  c.providers.set("codex", provider);

  const input = {
    provider: "codex",
    repository: repo,
    workspace_strategy: "current_repo",
    description: "Inspect the workspace",
    model: "first",
  };

  return { c, store, provider, mode, db, dir, input };
}

export async function finished(store: Store, id: string, turn = 1) {
  await until(() => {
    const task = store.get(id, "alice");

    return task.turn === turn && ["completed", "failed"].includes(task.status);
  });

  return store.get(id, "alice");
}
