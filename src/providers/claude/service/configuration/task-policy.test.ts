import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test } from "vitest";

import { Settings } from "../../../../core/service/features/settings/settings.ts";
import { Store } from "../../../../core/service/features/tasks/storage/store.ts";
import { startSchema, type Task } from "../../../../core/shared/tasks/model.ts";
import { readClaudeTaskOptions } from "../../shared/task-options.ts";
import { claudeTaskPolicy } from "./task-policy.ts";

const claudeOptions = (task: { provider_options?: Task["provider_options"] }) =>
  readClaudeTaskOptions(task);

test("Claude preparation checks native permission, approval decider, and effort before starting", () => {
  const store = new Store(":memory:");

  try {
    const defaults = new Settings(store.database, () => ["claude"]).values(
      "alice",
    );

    const input = startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Review",
    });

    const prepare = (overrides: Partial<typeof input>) =>
      claudeTaskPolicy.prepareStart({
        input: { ...input, ...overrides },
        defaults,
        authority: "parent",
      });

    assert.throws(
      () => prepare({ approval_mode: "ask_user" }),
      /Claude uses permission_mode and approval_decider/,
    );

    assert.throws(
      () =>
        prepare({
          provider_options: {
            claude: { permission_mode: "bypassPermissions" },
          },
        }),
      /exceeds the user-approved native mode/,
    );

    assert.throws(
      () =>
        prepare({
          provider_options: { claude: { approval_decider: "parent_agent" } },
        }),
      /requires user authorization/,
    );

    for (const reasoning_effort of ["none", "minimal"] as const) {
      assert.throws(() => prepare({ reasoning_effort }), /Claude reasoning/);
    }

    defaults.approvals.decider = "parent_agent";

    assert.doesNotThrow(() =>
      prepare({
        provider_options: { claude: { approval_decider: "parent_agent" } },
        reasoning_effort: "high",
      }),
    );

    const prepared = prepare({
      provider_options: { claude: { permission_mode: "plan" } },
    });

    assert.equal(claudeOptions(prepared).permission_mode, "plan");
    assert.equal(claudeOptions(prepared).permission_source, "task");
  } finally {
    store.close();
  }
});

test("Claude continuation reports only a missing transcript as a missing session", async () => {
  const dir = await mkdtemp(join(tmpdir(), "claude-policy-"));
  const path = join(dir, "session.jsonl");

  const validate = () =>
    claudeTaskPolicy.validateSession({ session_state_ref: path } as Task);

  try {
    await assert.rejects(validate(), { code: "session_missing" });
    await writeFile(path, "session");
    await assert.doesNotReject(validate());
    await assert.doesNotReject(claudeTaskPolicy.validateSession({} as Task));

    // An unreadable transcript may come back, so the session is kept.
    await chmod(dir, 0o000);
    await assert.rejects(validate(), { code: "EACCES" });
  } finally {
    await chmod(dir, 0o700);
    await rm(dir, { recursive: true });
  }
});
