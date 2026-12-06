import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { startSchema } from "../../../../core/shared/tasks/model.ts";
import { AppServerClient } from "./app-server-client.ts";
import { CodexProvider, type CodexRuntimeOptions } from "./provider.ts";
import { executionState, TaskServer, waitForExit } from "./task-server.ts";

it.each([
  "activity reconnect",
  "drop reply",
  "unloaded",
  "archived resume",
  "managed",
  "children",
  "child finishes after folder trust",
  "child follow-up at expiry",
  "child stopped after reply",
  "child failure",
  "child history unavailable",
  "child with missing root history",
  "child loses published root history",
  "child reconnect exhausted",
  "skills",
  "manual compact",
  "lost compact identity",
  "receipt",
  "fail",
  "shutdown failure",
  "before spawn",
  "abandon held turn",
  "retry held turn",
  "unconfirmed shutdown",
  "already stopped",
])("handles native turn recovery and cleanup on %s", async (prompt) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "codex-runtime-")));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const socketRoot = join(
    root,
    "service",
    "long-advertised-socket-path".repeat(4),
  );

  const childMode = prompt.startsWith("child");

  if (
    childMode ||
    ["managed", "lost compact identity", "archived resume"].includes(prompt)
  ) {
    await writeFile(
      join(root, "discovery-mode"),
      prompt === "child failure" ? "children" : prompt,
    );
  }

  const launch = {
    executable: fileURLToPath(
      new URL(
        "../../../../../tests/support/codex-app-server.mjs",
        import.meta.url,
      ),
    ),
    env: { PATH: process.env.PATH, HOME: root, CODEX_HOME: root },
    args: [],
  };

  const settings = vi.fn<CodexRuntimeOptions["settings"]>(async () => ({
    ...launch,
    discoveryHome: launch.env.CODEX_HOME,
    model: "fixture",
  }));

  const provider = new CodexProvider({
    socketRoot,
    sessionLaunch: async () => launch,
    settings,
  });

  const execution = {
    save: vi.fn((_state: Record<string, unknown>, record?: () => void) =>
      record?.(),
    ),
    terminal: vi.fn(),
    publishRoot: vi.fn(),
    nextRoot: vi.fn(),
    active: vi.fn(),
    closeSteers: vi.fn(),
    submitting: vi.fn(),
    rejected: vi.fn(),
  };

  const controller = new AbortController();

  const ctx: RunContext = {
    task: {
      ...startSchema.parse({
        provider: "fixture",
        repository: root,
        description: "Fixture",
      }),
      provider_options: {
        codex: {
          project_config: prompt !== "child finishes after folder trust",
          subagents: prompt !== "managed",
          approval_decider: childMode ? "parent_agent" : "user",
        },
      },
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
    signal: controller.signal,
    execution: {
      ...execution,
      publishRoot(output, completedAt) {
        execution.publishRoot(output, completedAt);

        if (!controller.signal.aborted) {
          writeFileSync(join(root, "root-published"), "");
        }
      },
    },
    session(id, ref) {
      ctx.task.session_id = id;
      ctx.task.session_state_ref = ref;
    },
    input: vi.fn(async () => ({ approved: false })),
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
    sessionOption: vi.fn((key, value) => {
      ctx.task.provider_options = {
        codex: { ...ctx.task.provider_options?.codex, [key]: value },
      };
    }),
  };

  function savedSession() {
    const id = randomUUID();
    ctx.session(id, join(root, "sessions", id + ".jsonl"));

    ctx.sessionOption("effective", {
      home: root,
      permission_profile: "ask",
      subagents: true,
    });

    return id;
  }

  if (prompt === "archived resume") {
    const id = savedSession();

    await expect(provider.run(ctx, prompt)).resolves.toMatchObject({
      reply: "reply from start 1",
    });

    expect(ctx.task.session_id).toBe(id);
    const calls = await readFile(join(root, "discovery-mode.calls"), "utf8");

    expect(calls).toContain(
      "thread/resume\nthread/read\nthread/unarchive\nthread/resume\n",
    );

    return;
  }

  if (prompt === "before spawn") {
    await expect(
      provider.recover(ctx, {
        owner: { key: randomUUID() },
        policy: { model: "fixture" },
        observed: [],
        promptId: randomUUID(),
        dispatched: false,
      }),
    ).rejects.toMatchObject({ code: "prompt_held" });

    expect(ctx.promptHeld).toHaveBeenCalledOnce();

    return;
  }

  if (
    [
      "abandon held turn",
      "retry held turn",
      "unconfirmed shutdown",
      "already stopped",
    ].includes(prompt)
  ) {
    const request = AppServerClient.prototype.request;

    const history = vi
      .spyOn(AppServerClient.prototype, "request")
      .mockImplementation(function (this: AppServerClient, method, params) {
        if (method === "thread/turns/list") {
          return Promise.reject(new Error("History unavailable"));
        }

        return request.call(this, method, params);
      });

    if (prompt === "unconfirmed shutdown") {
      await writeFile(join(root, "discovery-mode"), prompt);
    }

    await expect(provider.run(ctx, "drop reply")).rejects.toMatchObject({
      code: "turn_reconciliation_held",
    });

    const saved = executionState.parse(execution.save.mock.lastCall?.[0]);

    const shutdown = vi.fn((signal: () => Promise<void>) => signal());
    const server = new TaskServer(socketRoot, saved.owner.key);
    const pid = saved.owner.pid;
    if (!pid) throw new Error("Missing fixture PID");

    if (prompt === "retry held turn") {
      history.mockRestore();

      ctx.task.execution = {
        owner: "fixture",
        turn: 1,
        sent_before: 0,
        deadline: null,
        retrying_held_turn: true,
      };

      vi.spyOn(TaskServer.prototype, "signalListener").mockImplementationOnce(
        () => {
          throw new Error("Listener changed");
        },
      );

      await expect(provider.recover(ctx, saved)).rejects.toMatchObject({
        code: "execution_lost",
      });

      // A refused signal records no request, so the next attempt signals again.
      const refused = executionState.parse(execution.save.mock.lastCall?.[0]);
      expect(refused.retirement).toBeUndefined();

      vi.spyOn(
        TaskServer.prototype,
        "removeSocketDirectory",
      ).mockRejectedValueOnce(new Error("Could not confirm shutdown."));

      await expect(provider.recover(ctx, saved)).rejects.toMatchObject({
        code: "execution_lost",
        completed: { reply: "reply from start 1" },
      });

      const pending = executionState.parse(execution.save.mock.lastCall?.[0]);
      expect(pending.retirement).toBe("requested");

      await expect(provider.recover(ctx, pending)).resolves.toEqual({
        reply: "reply from start 1",
      });

      const confirmed = executionState.parse(execution.save.mock.lastCall?.[0]);
      expect(confirmed.retirement).toBe("confirmed");
      execution.terminal.mockClear();

      await expect(provider.recover(ctx, confirmed)).resolves.toEqual({
        reply: "reply from start 1",
      });

      // Runtime stops at the saved completion, not at this later retry.
      expect(execution.terminal).toHaveBeenCalledWith(
        confirmed.outcome?.completedAt,
      );

      await provider.abandon(confirmed, false, shutdown);
      expect(shutdown).not.toHaveBeenCalled();

      return;
    }

    if (prompt === "unconfirmed shutdown") {
      await expect(provider.abandon(saved, false, shutdown)).rejects.toThrow(
        /socket directory/,
      );

      // A stale alias with no listener keeps the workspace protected.
      await expect(provider.abandon(saved, true, shutdown)).rejects.toThrow(
        /socket directory/,
      );

      return;
    }

    if (prompt === "already stopped") {
      server.verifyListener(pid);
      process.kill(pid, "SIGTERM");
      await waitForExit(pid);
      await provider.abandon(saved, false, shutdown);
      // The recorded request lets a retry finish after the directory is gone.
      expect(shutdown).toHaveBeenCalledOnce();
      await provider.abandon(saved, true, shutdown);

      return;
    }

    await expect(provider.recover(ctx, saved)).rejects.toMatchObject({
      code: "turn_reconciliation_held",
    });

    await expect(
      provider.abandon(
        { ...saved, owner: { ...saved.owner, pid: undefined } },
        false,
        shutdown,
      ),
    ).rejects.toThrow(/verify/);

    await expect(
      provider.abandon(
        { ...saved, owner: { ...saved.owner, pid: process.pid } },
        false,
        shutdown,
      ),
    ).rejects.toThrow(/owner changed/);

    // The socket still reports the expected PID, but the check before the signal fails.
    const check = TaskServer.prototype.verifyListener;

    vi.spyOn(TaskServer.prototype, "verifyListener")
      .mockImplementationOnce(check)
      .mockImplementationOnce(() => {
        throw new Error("Listener changed");
      });

    await expect(provider.abandon(saved, false, shutdown)).rejects.toThrow(
      /Listener changed/,
    );

    // After a restart, a recorded request waits for the signalled server to drain.
    const checking = provider.abandon(saved, true, shutdown);
    server.verifyListener(pid);
    process.kill(pid, "SIGTERM");
    await checking;
    expect(shutdown).toHaveBeenCalledOnce();
    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  if (prompt === "receipt") {
    const steer = { id: "steer", text: "One more thing" };

    ctx.acceptSteers = (sink) => {
      expect(sink({ id: "command", text: "/compact" })).toBe(false);
      expect(execution.submitting).not.toHaveBeenCalledWith("command");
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

  if (prompt === "skills") {
    savedSession();
    ctx.command = "notebook";
    const result = await provider.run(ctx, "/notebook read this");

    expect(JSON.parse(result.reply)).toEqual([
      { type: "text", text: "read this", text_elements: [] },
      { type: "skill", name: "notebook", path: join(root, "SKILL.md") },
    ]);

    const connections = vi.spyOn(AppServerClient, "connect");

    const [suggestions] = await Promise.all([
      provider.commands(ctx.task),
      provider.commands(ctx.task),
    ]);

    expect(suggestions.map((c) => c.name)).toEqual(["compact", "notebook"]);

    await writeFile(join(root, "discovery-mode"), "disabled skill");

    expect(
      (await provider.commands(ctx.task)).some((c) => c.name === "notebook"),
    ).toBe(true);

    expect(connections).toHaveBeenCalledTimes(1);

    expect(
      (await provider.commands(ctx.task, "send")).some(
        (c) => c.name === "notebook",
      ),
    ).toBe(false);

    launch.env.CODEX_HOME = join(root, "other-home");

    expect(
      (await provider.commands(ctx.task)).some((c) => c.name === "notebook"),
    ).toBe(false);

    launch.env.CODEX_HOME = root;

    // Running a turn and sending a command retry failures. Suggestions reuse them.
    expect(settings.mock.calls.map(([, retryFailed]) => retryFailed)).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
    ]);

    for (const command of ["/notebook", "/two"]) {
      ctx.command = command.slice(1);

      await expect(provider.run(ctx, command)).rejects.toMatchObject({
        code: "start_rejected",
      });
    }

    return;
  }

  if (prompt === "manual compact" || prompt === "lost compact identity") {
    savedSession();
    ctx.command = "compact";
    const run = provider.run(ctx, "/compact");

    if (prompt === "lost compact identity") {
      await expect(run).rejects.toMatchObject({ code: "turn_failed" });
      expect(ctx.promptHeld).not.toHaveBeenCalled();
    } else {
      await expect(run).resolves.toEqual({ reply: "", commandOutput: true });

      expect(
        vi
          .mocked(ctx.emit)
          .mock.calls.filter(([type]) => type === "agent.compacted"),
      ).toEqual([["agent.compacted", {}, undefined]]);

      const saved = executionState.parse(execution.save.mock.lastCall?.[0]);

      await expect(provider.recover(ctx, saved)).resolves.toEqual({
        reply: "",
        commandOutput: true,
      });
    }

    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  if (prompt === "child stopped after reply") {
    execution.publishRoot.mockImplementationOnce(() => controller.abort());
    await expect(provider.run(ctx, prompt)).rejects.toThrow();
    expect(execution.publishRoot).toHaveBeenCalledOnce();

    expect(
      vi.mocked(ctx.fileChanged).mock.calls.map(([edit]) => edit.path),
    ).toEqual(["child.txt", "missed.txt"]);

    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  if (prompt === "child follow-up at expiry") {
    const request = AppServerClient.prototype.request;
    let admitted = false;
    let firstReplyAt = 0;

    execution.publishRoot.mockImplementationOnce(() => {
      firstReplyAt = performance.now();
    });

    vi.spyOn(AppServerClient.prototype, "request").mockImplementation(function (
      this: AppServerClient,
      method,
      params,
    ) {
      if (
        method === "server/diagnostics" &&
        firstReplyAt &&
        ctx.task.turn === 1
      ) {
        expect(performance.now() - firstReplyAt).toBeGreaterThanOrEqual(5000);
        admitted = true;
      }

      return request.call(this, method, params);
    });

    execution.nextRoot.mockImplementation(
      (prepare: (id: string) => Record<string, unknown>) => {
        if (!admitted) return;
        admitted = false;
        ctx.task.turn++;

        return {
          state: prepare("follow-up"),
          submission: { text: "continue" },
        };
      },
    );

    await expect(provider.run(ctx, prompt)).resolves.toEqual({
      reply: "reply from start 2",
    });

    expect(execution.publishRoot.mock.calls.map(([output]) => output)).toEqual([
      { reply: "reply from start 1" },
      { reply: "reply from start 2" },
    ]);

    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  if (prompt === "child finishes after folder trust") {
    execution.publishRoot.mockImplementationOnce(() => {
      ctx.task.provider_options = {
        codex: {
          ...ctx.task.provider_options?.codex,
          project_config: true,
          project_trust_from_turn: ctx.task.turn + 1,
        },
      };
    });

    await expect(provider.run(ctx, prompt)).resolves.toEqual({
      reply: "reply from start 1",
    });

    expect(execution.publishRoot).toHaveBeenCalledOnce();
    expect(execution.nextRoot).not.toHaveBeenCalled();
    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  const run = provider.run(ctx, prompt);

  if (prompt === "child reconnect exhausted") {
    await expect(run).rejects.toMatchObject({
      code: "execution_lost",
      message: "Codex repeatedly lost its connection.",
    });

    expect(await readFile(join(root, "interrupted-child"), "utf8")).toBe(
      "child",
    );

    expect(await readdir(socketRoot)).toEqual([]);

    return;
  }

  if (prompt === "shutdown failure") {
    await expect(run).rejects.toMatchObject({
      code: "execution_lost",
      completed: { reply: "reply from start 1" },
    });

    expect(execution.terminal).toHaveBeenCalledOnce();

    return;
  }

  if (prompt === "child with missing root history") {
    await expect(run).rejects.toThrow("Root history unavailable");
  } else if (prompt === "fail" || prompt === "child failure") {
    await expect(run).rejects.toThrow("fixture failure");
  } else {
    await expect(run).resolves.toEqual({ reply: "reply from start 1" });
  }

  if (childMode && prompt !== "child failure") {
    expect(execution.terminal).not.toHaveBeenCalled();

    if (prompt !== "child with missing root history") {
      expect(execution.publishRoot).toHaveBeenCalledOnce();

      expect(execution.publishRoot).toHaveBeenCalledWith(
        { reply: "reply from start 1" },
        expect.any(Number),
      );
    }
  } else {
    expect(execution.terminal).toHaveBeenCalledOnce();
  }

  expect(await readdir(socketRoot)).toEqual([]);

  if (prompt === "child loses published root history") {
    expect(
      vi
        .mocked(ctx.emit)
        .mock.calls.filter(([type]) => type === "agent.completed"),
    ).toHaveLength(1);
  }

  if (prompt === "receipt") {
    expect(ctx.steerTaken).toHaveBeenCalledWith("steer");
  }

  if (prompt === "activity reconnect") {
    const tools = vi
      .mocked(ctx.emit)
      .mock.calls.filter(([type]) => type.startsWith("tool."));

    const saved = executionState.parse(execution.save.mock.lastCall?.[0]);

    const searchId = JSON.stringify([
      ctx.task.session_id,
      saved.turnId,
      "lookup",
    ]);

    expect(tools.map(([type, data]) => [type, data])).toMatchObject([
      ["tool.started", { id: searchId, name: "Web search" }],
      [
        "tool.completed",
        {
          name: "Reasoning summary",
          content: "First public part\n\nSecond public part",
        },
      ],
      [
        "tool.completed",
        {
          id: searchId,
          content: "Find “policy”",
          page_url: "https://example.com",
        },
      ],
    ]);

    expect(JSON.stringify(vi.mocked(ctx.emit).mock.calls)).not.toContain(
      "private reasoning fixture",
    );
  }

  if (childMode) {
    expect(ctx.emit).toHaveBeenCalledWith(
      "tool.completed",
      expect.objectContaining({
        child_lifecycle: {
          thread_id: "child",
          kind: "started",
          name: "Check edits",
        },
        name: "Started Check edits",
        started_at: new Date(1_800_000_000_000).toISOString(),
        ...(prompt === "child history unavailable" && {
          input: expect.objectContaining({ title: "Verify file edits" }),
        }),
      }),
      new Date(1_800_000_000_001).toISOString(),
    );

    expect(
      vi.mocked(ctx.fileChanged).mock.calls.map(([edit]) => edit.path),
    ).toEqual(["child.txt", "missed.txt"]);

    expect(ctx.editUnrecorded).toHaveBeenCalledTimes(
      prompt.includes("history") ? 1 : 0,
    );
  }

  if (prompt === "children") {
    expect(ctx.input).toHaveBeenCalledWith(
      "Codex command",
      expect.objectContaining({
        agent_origin: expect.objectContaining({
          thread_id: "child",
          turn_id: "child-turn",
        }),
      }),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ required_decider: "user" }),
    );

    expect(ctx.planUpdated).not.toHaveBeenCalled();
    expect(ctx.visualShown).not.toHaveBeenCalled();
    expect(ctx.wrappedUp).not.toHaveBeenCalled();

    const updates = vi.mocked(ctx.sessionOption).mock.calls;

    expect(
      updates
        .filter(([key]) => key === "context_usage")
        .map(([, value]) => value),
    ).toEqual(
      [15, 9, 15].map((total_tokens) =>
        expect.objectContaining({ total_tokens }),
      ),
    );

    const totals = updates.filter(([key]) => key === "token_usage");
    expect(totals.length).toBeGreaterThan(0);

    for (const [, usage] of totals) {
      expect(usage).toMatchObject({
        thread_id: ctx.task.session_id,
        total: { totalTokens: 15 },
      });
    }

    const origin = {
      thread_id: "child",
      name: "Check edits",
      turn_id: "child-turn",
      parent_thread_id: ctx.task.session_id,
    };

    const patches = vi
      .mocked(ctx.emit)
      .mock.calls.filter(
        ([type, payload]) =>
          type === "tool.completed" &&
          "name" in payload &&
          payload.name === "Apply patch",
      );

    expect(patches.map(([, payload]) => payload)).toMatchObject([
      { agent_origin: origin, input: { paths: ["child.txt"] } },
      { agent_origin: origin, input: { paths: ["missed.txt"] } },
    ]);

    expect(
      vi
        .mocked(ctx.emit)
        .mock.calls.filter(([type]) => type === "agent.compacted"),
    ).toEqual([
      ["agent.compacted", {}, undefined],
      ["agent.compacted", { tokens: { before: 15, after: 9 } }, undefined],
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
        subagents: true,
      }),
    );

    await writeFile(join(root, "discovery-mode"), "legacy children");

    await expect(provider.run(ctx, "retry")).resolves.toMatchObject({
      reply: expect.any(String),
    });

    expect(ctx.sessionOption).toHaveBeenCalledWith(
      "effective",
      expect.objectContaining({ subagents: false }),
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
