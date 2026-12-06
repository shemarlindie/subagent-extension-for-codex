import { expect, it } from "vitest";

import type {
  Provider,
  RunContext,
} from "../../../../core/service/features/providers/types.ts";
import {
  eventData,
  pendingInput,
  setup,
  TestProvider,
  until,
} from "../../../../core/service/features/tasks/runtime/control-test-harness.ts";
import { codexTaskPolicy } from "../configuration/task-policy.ts";
import { nativeInput } from "./input.ts";

it("routes native approvals by profile and decider", async () => {
  const outcomes: unknown[] = [];

  const params = {
    threadId: "thread",
    turnId: "turn",
    itemId: "item",
    kind: "humanCommand",
    command: "echo fixture",
    availableDecisions: ["accept", "decline"],
  };

  async function run(ctx: RunContext) {
    const request = nativeInput.bind(undefined, ctx);

    outcomes.push(
      await request(
        "item/commandExecution/requestApproval",
        params,
        ctx.signal,
        "ask",
      ),
    );

    outcomes.push(
      await request(
        "item/permissions/requestApproval",
        { permissions: { network: { enabled: true } } },
        ctx.signal,
        "ask",
      ),
    );

    outcomes.push(
      await request(
        "item/commandExecution/requestApproval",
        { ...params, additionalPermissions: { network: { enabled: true } } },
        ctx.signal,
        "read-only",
      ),
    );

    outcomes.push(
      await request(
        "item/commandExecution/requestApproval",
        { ...params, kind: "command" },
        ctx.signal,
        "ask",
      ),
    );

    outcomes.push(
      await request(
        "item/fileChange/requestApproval",
        { itemId: "missing" },
        ctx.signal,
        "ask",
      ),
    );

    outcomes.push(
      await request(
        "item/fileChange/requestApproval",
        { itemId: "patch" },
        ctx.signal,
        "ask",
        [{ path: "/fixture/file", kind: { type: "add" } }],
      ),
    );

    const confirmation = {
      mode: "form",
      serverName: "notes",
      message: "Allow the notes MCP server to run save_note?",
      requestedSchema: { type: "object", properties: {} },
      _meta: {
        codex_approval_kind: "mcp_tool_call",
        tool_name: "save_note",
        tool_params_display: [{ name: "title", value: "Fixture" }],
      },
    };

    const elicit = (params: Record<string, unknown>) =>
      request("mcpServer/elicitation/request", params, ctx.signal, "ask");

    outcomes.push(await elicit({ ...confirmation, mode: "url" }));

    outcomes.push(
      await elicit({
        ...confirmation,
        requestedSchema: {
          type: "object",
          properties: { answer: { type: "string" } },
        },
      }),
    );

    outcomes.push(await elicit(confirmation));

    outcomes.push(
      await request(
        "item/tool/requestUserInput",
        {
          questions: ["source", "target"].map((id) => ({
            id,
            header: id,
            question: "Which branch?",
            isSecret: false,
          })),
        },
        ctx.signal,
        "ask",
      ),
    );

    return { reply: "Done" };
  }

  const worker: Provider = {
    id: "codex",
    taskPolicy: codexTaskPolicy,
    capabilities: new TestProvider().capabilities,
    retainsExecution: true,
    run,
  };

  const { c, repo, store } = await setup(worker);

  c.settings.update("alice", {
    set: { approvals: { decider: "parent_agent" } },
  });

  for (const permission_profile of ["auto", "full-access"]) {
    await expect(
      c.start(
        "alice",
        {
          provider: "codex",
          repository: repo,
          description: "Fixture",
          provider_options: { codex: { permission_profile } },
        },
        "parent",
      ),
    ).rejects.toThrow(/Only the user can broaden/);
  }

  const t = await c.start("alice", {
    provider: "codex",
    repository: repo,
    description: "Fixture",
  });

  await until(() => !!store.get(t.id, "alice").pending_input);
  const first = pendingInput(store, t.id);
  expect(first.required_decider).toBe("user");

  expect(() =>
    c.input("alice", t.id, first.id, true, undefined, undefined, "parent"),
  ).toThrow(/user approval/);

  c.input("alice", t.id, first.id, true);

  for (const tool of ["Codex command", "Codex file change", "Codex MCP tool"]) {
    await until(
      () =>
        store.get(t.id, "alice").pending_input?.required_decider ===
        "parent_agent",
    );

    const req = pendingInput(store, t.id);
    expect(req.tool).toBe(tool);

    if (tool === "Codex file change") {
      expect(req.presentation?.description).toContain("/fixture/file");
    }

    // The message already names the server and tool, so only arguments show.
    if (tool === "Codex MCP tool") {
      expect(req.presentation?.details).toEqual([
        { name: "title", value: "Fixture" },
      ]);
    }

    c.input(
      "alice",
      t.id,
      req.id,
      tool === "Codex MCP tool",
      undefined,
      undefined,
      "parent",
    );
  }

  await until(
    () => store.get(t.id, "alice").pending_input?.kind === "question",
  );

  const question = pendingInput(store, t.id);
  expect(question.required_decider).toBe("parent_agent");

  c.input(
    "alice",
    t.id,
    question.id,
    true,
    {
      answers: {
        "Which branch? (source)": "feature",
        "Which branch? (target)": "main",
      },
    },
    undefined,
    "parent",
  );

  await until(() => store.get(t.id, "alice").status === "completed");

  expect(outcomes).toEqual([
    { decision: "accept" },
    { permissions: {}, scope: "turn" },
    { decision: "decline" },
    { decision: "decline" },
    { decision: "decline" },
    { decision: "decline" },
    { action: "decline", content: null },
    { action: "decline", content: null },
    { action: "accept", content: {} },
    {
      answers: {
        source: { answers: ["feature"] },
        target: { answers: ["main"] },
      },
    },
  ]);

  expect(eventData(store, t.id, "agent.input_required")).toHaveLength(5);

  expect(eventData(store, t.id, "agent.input_decision")).toMatchObject([
    { authority: "user", approved: true },
    { authority: "parent", approved: false },
    { authority: "parent", approved: false },
    { authority: "parent", approved: true },
    { authority: "parent", approved: true },
  ]);
});
