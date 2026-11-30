import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import { executionTaskPolicy } from "../../../../core/service/features/providers/task-policy.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { startSchema } from "../../../../core/shared/tasks/model.ts";
import { CodexProvider } from "./provider.ts";
import { executionState } from "./task-server.ts";

it.each([
  "drop reply",
  "unloaded",
  "managed",
  "compact",
  "receipt",
  "fail",
  "shutdown failure",
  "before spawn",
])("handles native turn recovery and cleanup on %s", async (prompt) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "codex-runtime-")));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const socketRoot = join(
    root,
    "service",
    "long-advertised-socket-path".repeat(4),
  );

  if (prompt === "managed") {
    await writeFile(join(root, "discovery-mode"), "managed");
  }

  const provider = new CodexProvider({
    socketRoot,
    dataDirectory: join(root, "service"),
    taskPolicy: executionTaskPolicy,
    capabilities: {
      interrupt: true,
      session_continue: true,
      session_state_portable: false,
      interactive_input: false,
      worktree: true,
      cost_budget: false,
      runtime_budget: true,
      token_budget: false,
      subagents: false,
      parallel_subagents: false,
      dynamic_subagents: false,
      slash_commands: false,
    },
    settings: async () => ({
      executable: fileURLToPath(
        new URL(
          "../../../../../tests/support/codex-app-server.mjs",
          import.meta.url,
        ),
      ),
      home: root,
      env: { PATH: process.env.PATH, HOME: root },
      args: [],
      model: "fixture",
      permissions: "readonly",
    }),
  });

  const execution = {
    save: vi.fn((_state: Record<string, unknown>, record?: () => void) =>
      record?.(),
    ),
    terminal: vi.fn(),
    active: vi.fn(),
    closeSteers: vi.fn(),
    submitting: vi.fn(),
    rejected: vi.fn(),
  };

  const ctx: RunContext = {
    task: {
      ...startSchema.parse({
        provider: "fixture",
        repository: root,
        description: "Fixture",
      }),
      provider_options: { codex: { approval_decider: "user" } },
      id: "task",
      owner: "user",
      created_by: "user",
      status: "running",
      title: "Fixture",
      created_at: "",
      updated_at: "",
      workspace: root,
      turn: 1,
      runtime_ms: 0,
      instructions_sent: 0,
      pending_steers: [],
      queue: [],
    },
    attachments: root,
    signal: new AbortController().signal,
    execution,
    session(id, ref) {
      ctx.task.session_id = id;
      ctx.task.session_state_ref = ref;
    },
    input: vi.fn(),
    delta: vi.fn(),
    emit: vi.fn(),
    emitOpaque: vi.fn(),
    fileChanged: vi.fn(),
    editUnrecorded: vi.fn(),
    acceptSteers: vi.fn(),
    steerTaken: vi.fn(),
    promptHeld: vi.fn(),
    planUpdated: vi.fn(),
    visualShown: vi.fn(),
    wrappedUp: vi.fn(),
    sessionOption: vi.fn(),
  };

  if (prompt === "before spawn") {
    await expect(
      provider.recover(ctx, {
        owner: { key: randomUUID() },
        policy: {
          home: root,
          model: "fixture",
          permissions: "readonly",
        },
        observed: [],
        promptId: randomUUID(),
        dispatched: false,
      }),
    ).rejects.toMatchObject({ code: "prompt_held" });

    expect(ctx.promptHeld).toHaveBeenCalledOnce();

    return;
  }

  if (prompt === "receipt") {
    const steer = { id: "steer", text: "One more thing" };

    ctx.acceptSteers = (sink) => {
      sink(steer);
    };

    execution.submitting.mockImplementationOnce(() => {
      ctx.task.pending_steers.push({
        id: steer.id,
        message: steer.text,
        from: "user",
        submission: "attempted",
      });

      return true;
    });
  }

  const run = provider.run(ctx, prompt);

  if (prompt === "shutdown failure") {
    await expect(run).rejects.toMatchObject({
      code: "execution_lost",
      completedReply: "reply from start 1",
    });

    expect(execution.terminal).toHaveBeenCalledOnce();

    return;
  }

  if (prompt === "fail") await expect(run).rejects.toThrow("fixture failure");
  else await expect(run).resolves.toEqual({ reply: "reply from start 1" });
  expect(execution.terminal).toHaveBeenCalledOnce();
  expect(await readdir(socketRoot)).toEqual([]);

  if (prompt === "receipt") {
    expect(ctx.steerTaken).toHaveBeenCalledWith("steer");
  }

  if (prompt === "compact") {
    expect(
      vi
        .mocked(ctx.emit)
        .mock.calls.filter(([type]) => type === "agent.compacted"),
    ).toEqual([
      ["agent.compacted", {}],
      ["agent.compacted", { tokens: { before: 15, after: 9 } }],
    ]);
  }

  if (prompt === "managed") {
    expect(ctx.sessionOption).toHaveBeenCalledWith(
      "token_usage",
      expect.objectContaining({
        thread_id: ctx.task.session_id,
        through_turn: ctx.task.turn,
        total: expect.objectContaining({ totalTokens: 15 }),
      }),
    );

    expect(ctx.sessionOption).toHaveBeenCalledWith(
      "effective",
      expect.objectContaining({
        permission_profile: "read-only",
        model: "managed-model",
        effort: "low",
      }),
    );
  }

  if (prompt === "drop reply") {
    // A service restart after retirement can see a PID that now belongs to another process.
    const saved = executionState.parse(execution.save.mock.lastCall?.[0]);

    await expect(
      provider.recover(ctx, {
        ...saved,
        owner: { ...saved.owner, pid: process.pid },
      }),
    ).resolves.toEqual({ reply: "reply from start 1" });
  }
});
