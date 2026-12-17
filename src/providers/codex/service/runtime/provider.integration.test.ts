import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished, vi } from "vitest";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { startSchema } from "../../../../core/shared/tasks/model.ts";
import { AppServerClient } from "./app-server-client.ts";
import { CodexProvider, type CodexRuntimeOptions } from "./provider.ts";

const viewedImage = {
  name: "design.png",
  file: "copy.png",
  mime_type: "image/png" as const,
  bytes: 8,
};

it.each([
  "activity history",
  "drop reply",
  "drop start",
  "turn list failure",
  "archived resume",
  "managed",
  "children",
  "child finishes after folder trust",
  "child follow-up at expiry",
  "child stopped after reply",
  "child failure",
  "child history unavailable",
  "child with missing root history",
  "skills",
  "manual compact",
  "lost compact identity",
  "drop steer",
  "fail",
  "shutdown failure",
])("handles a native turn on %s", async (prompt) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "codex-runtime-")));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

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

  if (prompt === "turn list failure") {
    await writeFile(join(root, "discovery-mode"), "turn list failure");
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
    serviceFolder: root,
    sessionLaunch: async () => launch,
    settings,
  });

  const execution = {
    terminal: vi.fn(),
    publishRoot: vi.fn(),
    nextRoot: vi.fn(),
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
      pending_steers: [],
      queue: [],
    },
    taskFolder: root,
    attachments: root,
    visuals: {
      staging: join(root, "staging"),
      published: join(root, "published"),
    },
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
    promptSent: vi.fn(),
    promptHeld: vi.fn(),
    planUpdated: vi.fn(),
    visualShown: vi.fn(),
    fileShown: vi.fn(() => 1),
    imageViewed: vi.fn(() => viewedImage),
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

  if (prompt === "drop steer") {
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

    launch.env.CODEX_HOME = join(root, "other-home");

    expect(
      (await provider.commands(ctx.task)).some((c) => c.name === "notebook"),
    ).toBe(false);

    launch.env.CODEX_HOME = root;

    // Running a turn retries failures. Command reads reuse them.
    expect(settings.mock.calls.map(([, retryFailed]) => retryFailed)).toEqual([
      true,
      false,
      false,
      false,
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
      await expect(run).rejects.toMatchObject({ code: "turn_lost" });
      expect(ctx.promptHeld).not.toHaveBeenCalled();
    } else {
      await expect(run).resolves.toEqual({ reply: "", commandOutput: true });

      expect(
        vi
          .mocked(ctx.emit)
          .mock.calls.filter(([type]) => type === "agent.compacted"),
      ).toEqual([["agent.compacted", {}, undefined]]);
    }

    return;
  }

  if (prompt === "child stopped after reply") {
    execution.publishRoot.mockImplementationOnce(() => controller.abort());
    await expect(provider.run(ctx, prompt)).rejects.toThrow();
    expect(execution.publishRoot).toHaveBeenCalledOnce();

    expect(
      vi.mocked(ctx.fileChanged).mock.calls.map(([edit]) => edit.path),
    ).toEqual(["child.txt", "missed.txt"]);

    return;
  }

  if (prompt === "child follow-up at expiry") {
    let firstReplyAt = 0;

    execution.publishRoot.mockImplementationOnce(() => {
      firstReplyAt = performance.now();
    });

    // A follow-up that arrives as the idle children expire still runs.
    execution.nextRoot.mockImplementation(() => {
      if (
        ctx.task.turn !== 1 ||
        !firstReplyAt ||
        performance.now() - firstReplyAt < 5000
      ) {
        return;
      }

      ctx.task.turn++;

      return {
        submissionId: "follow-up",
        submission: { text: "continue" },
      };
    });

    await expect(provider.run(ctx, prompt)).resolves.toEqual({
      reply: "reply from start 2",
    });

    expect(execution.publishRoot.mock.calls.map(([output]) => output)).toEqual([
      { reply: "reply from start 1" },
      { reply: "reply from start 2" },
    ]);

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

    return;
  }

  const run = provider.run(ctx, prompt);

  if (prompt === "drop start") {
    // Codex exited on its own, so a command may still be running.
    await expect(run).rejects.toMatchObject({ code: "execution_lost" });
    expect(ctx.promptHeld).not.toHaveBeenCalled();
    expect(existsSync(join(root, "signals"))).toBe(false);

    return;
  }

  if (prompt === "drop reply" || prompt === "drop steer") {
    // The service stops a server it lost contact with, then ends the turn.
    await expect(run).rejects.toMatchObject({ code: "turn_lost" });
    expect(ctx.steerTaken).not.toHaveBeenCalled();
    expect(ctx.promptHeld).not.toHaveBeenCalled();
    expect(ctx.promptSent).toHaveBeenCalledOnce();
    expect(await readFile(join(root, "signals"), "utf8")).toBe("SIGTERM\n");

    return;
  }

  if (prompt === "shutdown failure") {
    // The reply was published before Codex failed to exit cleanly.
    await expect(run).rejects.toMatchObject({ code: "execution_lost" });
    expect(execution.terminal).toHaveBeenCalledOnce();

    expect(execution.publishRoot).toHaveBeenCalledWith(
      { reply: "reply from start 1" },
      expect.any(Number),
    );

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

  if (prompt === "activity history") {
    const tools = vi
      .mocked(ctx.emit)
      .mock.calls.filter(([type]) => type.startsWith("tool."));

    // The item ID names the session and its native turn.
    const searchId = expect.stringMatching(
      new RegExp(
        `^\\[${JSON.stringify(ctx.task.session_id)},"[\\w-]+","lookup"\\]$`,
      ),
    );

    expect(tools.map(([type, data]) => [type, data])).toMatchObject([
      ["tool.started", { id: searchId, name: "Web search" }],
      [
        "tool.completed",
        {
          name: "Reasoning summary",
          content: "First public part\n\nSecond public part",
        },
      ],
      ["tool.started", { name: "View image" }],
      ["tool.completed", { name: "View image", viewed_image: viewedImage }],
      [
        "tool.completed",
        {
          id: searchId,
          content: "Find “policy”",
          page_url: "https://example.com",
        },
      ],
    ]);

    // The view arrives live and again in the turn's history.
    expect(ctx.imageViewed).toHaveBeenCalledOnce();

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
      "user",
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

    const image = {
      id: JSON.stringify(["child", "child-turn", "image"]),
      name: "View image",
      input: { path: "/workspace/design.png" },
      agent_origin: origin,
    };

    expect(
      vi
        .mocked(ctx.emit)
        .mock.calls.filter(([, data]) => "id" in data && data.id === image.id),
    ).toEqual([
      ["tool.started", image, undefined],
      ["tool.completed", image, undefined],
    ]);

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
});
