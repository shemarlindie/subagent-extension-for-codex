import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import type {
  Options,
  SDKUserMessage,
  Settings,
} from "@anthropic-ai/claude-agent-sdk";
import { test } from "vitest";

import { readyClaudeCli } from "../../../../../tests/support/claude-cli.ts";
import {
  type RunContext,
  type Steer,
} from "../../../../core/service/features/providers/types.ts";
import { startSchema, type Task } from "../../../../core/shared/tasks/model.ts";
import { now } from "../../../../core/shared/time.ts";
import {
  claudeOverrideDefaults,
  resolveClaudePolicy,
} from "../../shared/permissions.ts";
import { contextUsage } from "./claude-test-harness.ts";
import { ClaudeAgentProvider } from "./provider.ts";

type Frame = Record<string, unknown>;

const result = (text: string, subtype = "success") => ({
  type: "result",
  subtype,
  is_error: subtype !== "success",
  result: text,
  ...(subtype === "success" ? {} : { errors: ["aborted"] }),
  total_cost_usd: 0.1,
  usage: {},
});

const endTurn = {
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "message_delta", delta: { stop_reason: "end_turn" } },
};

const lifecycle = (command_uuid: string, state: string) => ({
  type: "command_lifecycle",
  command_uuid,
  state,
});

async function context() {
  const workspace = await mkdtemp(join(tmpdir(), "claude-steering-"));
  execFileSync("git", ["init", "-q", workspace]);
  const abort = new AbortController();
  const events: { type: string }[] = [];
  const taken: string[] = [];
  const deltas: [string, string][] = [];
  let sink: ((steer: Steer) => boolean) | undefined;

  const task: Task = {
    ...startSchema.parse({
      provider: "claude",
      repository: "/repo",
      description: "Review",
    }),
    repository: workspace,
    workspace,
    id: "task-steering",
    title: "Review",
    owner: "alice",
    created_by: "user",
    status: "running",
    created_at: now(),
    updated_at: now(),
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
    provider_options: {
      claude: {
        permission_mode: "plan",
        approval_decider: "user",
        permission_source: "task",
        claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
      },
    },
  };

  const c: RunContext = {
    attachments: join(workspace, "attachments"),
    visuals: {
      staging: join(workspace, "staging"),
      published: join(workspace, "published"),
    },
    fileChanged: () => {},
    editUnrecorded: () => {},
    task,
    signal: abort.signal,
    emit: (type) => events.push({ type }),
    emitOpaque: (type) => events.push({ type }),
    session: () => {},
    sessionOption: () => {},
    promptSent: () => {},
    promptHeld: () => {},
    input: async () => ({ approved: false }),
    acceptSteers: (s) => (sink = s),
    steerTaken: (id) => taken.push(id),
    planUpdated: () => {},
    visualShown: () => 1,
    fileShown: () => 1,
    wrappedUp: () => {},
    delta: (id, text) => deltas.push([id, text]),
  };

  return {
    c,
    abort,
    events,
    taken,
    deltas,
    steer: (steer: Steer) => {
      assert.ok(sink, "The turn accepts steers");

      return sink(steer);
    },
  };
}

/**
 * A query that reads the streamed prompt and plays `script`, which yields
 * CLI frames and can wait for the next prompt message.
 */
function fakeQuery(
  script: (
    next: () => Promise<SDKUserMessage & { uuid: string }>,
  ) => AsyncGenerator<Frame>,
  controls: Partial<
    Record<"interrupt" | "cancelAsyncMessage" | "applyFlagSettings", unknown>
  > = {},
) {
  let options: Options | undefined;

  const launch = ((args: {
    prompt: AsyncIterable<SDKUserMessage>;
    options: Options;
  }) => {
    options = args.options;
    const reader = args.prompt[Symbol.asyncIterator]();

    const next = async () => {
      const message = (await reader.next()).value as unknown as SDKUserMessage;
      assert.ok(message.uuid, "Each prompt message has a uuid");

      return { ...message, uuid: message.uuid };
    };

    return Object.assign(script(next), {
      close() {},
      getContextUsage: async () => contextUsage(10_000),
      ...controls,
    });
  }) as unknown as ConstructorParameters<typeof ClaudeAgentProvider>[0];

  const launched = () => {
    assert.ok(options, "The query launched");

    return options;
  };

  return { launch, options: launched };
}

test("a steer goes into the running turn as a priority next message, and is taken when the CLI starts it", async () => {
  const ctx = await context();
  let steerMessage: SDKUserMessage | undefined;

  const query = fakeQuery(async function* (next) {
    assert.equal((await next()).message.content, "Prompt");

    yield {
      type: "assistant",
      parent_tool_use_id: null,
      message: { content: [{ type: "tool_use", id: "t", name: "Read" }] },
    };

    assert.equal(ctx.steer({ id: "msg_1", text: "Also this" }), true);
    // A command waits for a turn of its own.
    assert.equal(ctx.steer({ id: "msg_2", text: "/compact" }), false);
    const message = await next();
    steerMessage = message;
    yield lifecycle(message.uuid, "queued");
    yield lifecycle(message.uuid, "started");
    yield endTurn;
    yield result("Done");
  });

  const reply = await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(reply, { reply: "Done" });
  assert.equal(steerMessage?.priority, "next");
  assert.equal(steerMessage?.message.content, "Also this");
  assert.deepEqual(ctx.taken, ["msg_1"]);
  assert.equal(query.options().includePartialMessages, true);
  // Stream frames and lifecycle frames aren't stored as events.
  assert.ok(!ctx.events.some((e) => e.type === "claude.activity"));
});

test("the first attachment folder is registered before delivery and keeps the turn's permission rules", async () => {
  const ctx = await context();
  const folder = ctx.c.attachments;
  const updates: Settings[] = [];

  const query = fakeQuery(
    async function* (next) {
      await next();
      assert.equal(query.options().additionalDirectories, undefined);
      assert.deepEqual(updates, []);

      await mkdir(folder);
      ctx.steer({ id: "first", text: "Read attachment" });
      assert.equal((await next()).message.content, "Read attachment");
      const settings = query.options().settings as Settings;

      assert.deepEqual(updates, [
        {
          permissions: {
            ...settings.permissions,
            additionalDirectories: [folder],
          },
        },
      ]);

      ctx.steer({ id: "second", text: "Read another" });
      await next();
      assert.equal(updates.length, 1);
      yield result("Done");
    },
    {
      async applyFlagSettings(settings: Settings) {
        await setImmediate();
        updates.push(settings);
      },
    },
  );

  await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );
});

test("a rejected attachment folder update still delivers the steer and retries on the next message", async () => {
  const ctx = await context();
  let attempts = 0;

  const query = fakeQuery(
    async function* (next) {
      await next();
      await mkdir(ctx.c.attachments);

      for (const text of ["Read the attachment", "Read it again"]) {
        ctx.steer({ id: text, text });
        assert.equal((await next()).message.content, text);
      }

      yield result("Done");
    },
    {
      async applyFlagSettings() {
        if (++attempts === 1) throw new Error("Settings update rejected");
      },
    },
  );

  const reply = await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(reply, { reply: "Done" });
  assert.equal(attempts, 2);
});

test("a steer already waiting when the turn starts follows the prompt", async () => {
  const ctx = await context();
  const received: unknown[] = [];

  ctx.c.acceptSteers = (sink) =>
    void sink({ id: "msg_early", text: "Also this" });

  const query = fakeQuery(async function* (next) {
    received.push(
      (await next()).message.content,
      (await next()).message.content,
    );

    yield result("Done");
  });

  await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(received, ["Prompt", "Also this"]);
});

test("only a turn's first start says which mode the task got, since a later one follows from the turn", async () => {
  const ctx = await context();
  const effective: unknown[] = [];

  // An explicit model it runs, so only the mode could be recorded.
  ctx.c.task.model = "model";

  ctx.c.sessionOption = (key, values) => {
    if (key === "effective") effective.push(values);
  };

  const init = (permissionMode: string) => ({
    type: "system",
    subtype: "init",
    model: "model",
    tools: [],
    permissionMode,
  });

  const query = fakeQuery(async function* (next) {
    await next();
    yield init("plan");
    yield init("acceptEdits");
    yield result("Done");
  });

  await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(effective, []);
});

test("a steer the turn won't take is withdrawn as the final message ends, and no more are accepted", async () => {
  const ctx = await context();
  const cancelled: string[] = [];
  let uuid = "";

  const query = fakeQuery(
    async function* (next) {
      await next();
      ctx.steer({ id: "msg_late", text: "Late" });
      uuid = (await next()).uuid;
      yield lifecycle(uuid, "queued");
      yield endTurn;
      assert.equal(ctx.steer({ id: "msg_later", text: "Later" }), false);
      yield result("Done");
    },
    {
      cancelAsyncMessage: async (id: string) => {
        cancelled.push(id);

        return true;
      },
    },
  );

  await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(cancelled, [uuid]);
  assert.deepEqual(ctx.taken, []);
});

test("a steer that can't be withdrawn runs after the result, and the turn ends with its reply", async () => {
  const ctx = await context();

  const query = fakeQuery(
    async function* (next) {
      await next();
      ctx.steer({ id: "msg_late", text: "Late" });
      const { uuid } = await next();
      yield endTurn;
      yield result("First");
      yield lifecycle(uuid, "started");
      yield endTurn;
      yield result("Second");
    },
    { cancelAsyncMessage: async () => false },
  );

  const reply = await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(reply, { reply: "Second" });
  assert.deepEqual(ctx.taken, ["msg_late"]);
});

/** The turn's reply when the CLI plays `frames`, given the prompt's uuid. */
const replyTo = async (frames: (uuid: string) => Frame[]) => {
  const ctx = await context();

  const query = fakeQuery(async function* (next) {
    const { uuid } = await next();
    yield* frames(uuid);
  });

  return new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );
};

test("a result from before the prompt started doesn't end the turn", async () => {
  assert.deepEqual(
    await replyTo((uuid) => [
      lifecycle(uuid, "queued"),
      result(""),
      lifecycle(uuid, "started"),
      result("Answer"),
    ]),
    { reply: "Answer" },
  );
});

test("the prompt's own empty result ends the turn", async () => {
  assert.deepEqual(
    await replyTo((uuid) => [
      lifecycle(uuid, "queued"),
      result(""),
      lifecycle(uuid, "started"),
      result(""),
      result("Unreached"),
    ]),
    { reply: "" },
  );
});

test("a command with an empty result replies with what it printed", async () => {
  assert.deepEqual(
    await replyTo(() => [
      {
        type: "user",
        isReplay: true,
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: "<local-command-stdout>Compacted </local-command-stdout>",
        },
      },
      result(""),
    ]),
    { reply: "Compacted", commandOutput: true },
  );
});

test("an error ends the turn before the prompt starts, with its own text", async () => {
  for (const [text, expected] of [
    ["Invalid API key", /^Error: Invalid API key$/],
    ["", /^Error: Claude reported an error with no message$/],
  ] as const) {
    await assert.rejects(
      replyTo((uuid) => [
        lifecycle(uuid, "queued"),
        { ...result(text), is_error: true },
      ]),
      expected,
    );
  }
});

test("an interrupt ends the turn through the query, cancelling queued messages, without stopping the process", async () => {
  const ctx = await context();
  const interrupts: unknown[] = [];
  let release!: () => void;
  const interrupted = new Promise<void>((resolve) => (release = resolve));

  const query = fakeQuery(
    async function* (next) {
      await next();
      ctx.abort.abort();
      await interrupted;
      yield result("", "error_during_execution");
    },
    {
      interrupt: async (options: unknown) => {
        interrupts.push(options);
        release();
      },
    },
  );

  await assert.rejects(
    new ClaudeAgentProvider(query.launch, readyClaudeCli).run(ctx.c, "Prompt"),
    { code: "error_during_execution", message: "aborted" },
  );

  assert.deepEqual(interrupts, [{ cancelQueued: true }]);
  assert.equal(query.options().abortController?.signal.aborted, false);
});

test("an interrupt that fails stops the process instead", async () => {
  const ctx = await context();

  const query = fakeQuery(
    async function* (next) {
      await next();
      ctx.abort.abort();

      const { abortController } = query.options();
      assert.ok(abortController);

      await new Promise<void>((resolve) =>
        abortController.signal.addEventListener("abort", () => resolve()),
      );

      yield result("", "error_during_execution");
    },
    {
      interrupt: async () => {
        throw new Error("Not supported");
      },
    },
  );

  await assert.rejects(
    new ClaudeAgentProvider(query.launch, readyClaudeCli).run(ctx.c, "Prompt"),
    { code: "error_during_execution", message: "aborted" },
  );

  assert.equal(query.options().abortController?.signal.aborted, true);
});

test("the main worker's text streams as deltas, and other stream frames are left out", async () => {
  const ctx = await context();

  const frame = (event: Frame, parent: string | null = null) => ({
    type: "stream_event",
    parent_tool_use_id: parent,
    event,
  });

  const query = fakeQuery(async function* (next) {
    await next();
    yield frame({ type: "message_start", message: { id: "msg_1" } });

    yield frame({
      type: "content_block_delta",
      delta: { type: "text_delta", text: "Hel" },
    });

    // A subagent's text and other deltas don't stream.
    yield frame(
      { type: "content_block_delta", delta: { type: "text_delta", text: "x" } },
      "toolu_1",
    );

    yield frame({
      type: "content_block_delta",
      delta: { type: "input_json_delta", partial_json: "{" },
    });

    yield frame({
      type: "content_block_delta",
      delta: { type: "text_delta", text: "lo" },
    });

    yield endTurn;
    yield result("Hello");
  });

  await new ClaudeAgentProvider(query.launch, readyClaudeCli).run(
    ctx.c,
    "Prompt",
  );

  assert.deepEqual(ctx.deltas, [
    ["msg_1", "Hel"],
    ["msg_1", "lo"],
  ]);

  assert.ok(!ctx.events.some((e) => e.type === "claude.activity"));
});
