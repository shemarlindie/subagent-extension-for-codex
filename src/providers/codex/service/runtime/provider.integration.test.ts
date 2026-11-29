import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import { executionTaskPolicy } from "../../../../core/service/features/providers/task-policy.ts";
import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { startSchema } from "../../../../core/shared/tasks/model.ts";
import { CodexProvider } from "./provider.ts";

it.each(["drop reply", "success", "fail"])(
  "settles the original turn and releases its server on %s",
  async (prompt) => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), "codex-runtime-")),
    );

    onTestFinished(() => rm(root, { recursive: true, force: true }));

    const socketRoot = join(
      root,
      "service",
      "long-advertised-socket-path".repeat(4),
    );

    const provider = new CodexProvider({
      socketRoot,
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
        env: { PATH: process.env.PATH },
        args: [],
        model: "fixture",
        permissions: "readonly",
        approvalPolicy: "never",
        approvalsReviewer: "user",
      }),
    });

    const execution = {
      save: vi.fn(),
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

    const run = provider.run(ctx, prompt);
    if (prompt === "fail") await expect(run).rejects.toThrow("fixture failure");
    else await expect(run).resolves.toEqual({ reply: "reply from start 1" });
    expect(execution.terminal).toHaveBeenCalledOnce();
    expect(await readdir(socketRoot)).toEqual([]);
  },
);
