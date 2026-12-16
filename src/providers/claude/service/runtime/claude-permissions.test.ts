import assert from "node:assert/strict";
import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type Options } from "@anthropic-ai/claude-agent-sdk";
import { expect, test, vi } from "vitest";

import {
  fakeClaudePath,
  readyClaudeCli,
} from "../../../../../tests/support/claude-cli.ts";
import {
  claudeOverrideDefaults,
  resolveClaudePolicy,
} from "../../shared/permissions.ts";
import { adminTokenRule } from "../configuration/file-access.ts";
import { claudeTaskPolicy } from "../configuration/task-policy.ts";
import {
  askPermission,
  captureOptions,
  context,
  preToolUseHook,
  setClaudeOptions,
} from "./claude-test-harness.ts";
import { ClaudeAgentProvider } from "./provider.ts";
import { claudeTurnOptions } from "./turn-options.ts";

test("M6 PostToolUse records subagent edits and returns an empty result after recorder failures", async () => {
  const { c, workspace } = await context();

  const options = await claudeTurnOptions(
    c,
    fakeClaudePath,
    new AbortController(),
  );

  const hook = options.hooks?.PostToolUse?.[0]?.hooks[0];
  assert.ok(hook, "PostToolUse hook is registered");

  const input = {
    hook_event_name: "PostToolUse" as const,
    tool_name: "Write",
    tool_input: { file_path: join(workspace, "sub.txt"), content: "sub\n" },
    tool_response: {
      type: "create",
      filePath: join(workspace, "sub.txt"),
      content: "sub\n",
      originalFile: null,
      structuredPatch: [],
    },
    session_id: "session-test",
    transcript_path: "transcript-test",
    cwd: workspace,
    tool_use_id: "subagent-write",
    agent_id: "child-agent",
  };

  expect(options.settings).toMatchObject({ bashEditDiffEnabled: true });

  expect(await hook(input, input.tool_use_id, { signal: c.signal })).toEqual(
    {},
  );

  expect(c.fileChanged).toHaveBeenCalledWith(
    expect.objectContaining({
      path: join(workspace, "sub.txt"),
      created: true,
      source: "tool",
    }),
  );

  vi.mocked(c.fileChanged).mockImplementation(() => {
    throw new Error("recording failed");
  });

  expect(await hook(input, input.tool_use_id, { signal: c.signal })).toEqual(
    {},
  );
});

test("every task denies the admin token, and its hook denies file tools on it", async () => {
  const { c, data: folder } = await context();
  const data = await realpath(folder);
  const token = join(data, "admin-token");
  await writeFile(token, "token");
  // Worktrees live in the data directory.
  const workspace = join(data, "worktrees", "task-test");
  await mkdir(workspace, { recursive: true });
  await writeFile(join(workspace, "own.txt"), "own");
  await symlink(token, join(workspace, "link"));
  c.task.workspace = workspace;
  c.task.worker_profile = "implementer";

  setClaudeOptions(c.task, {
    permission_mode: "default",
    claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
  });

  const options = await claudeTurnOptions(
    c,
    fakeClaudePath,
    new AbortController(),
  );

  expect(options.settings.permissions?.deny).toContain(`Read(/${token})`);

  assert.equal(
    adminTokenRule("C:\\data\\admin-token"),
    "Read(//c/data/admin-token)",
  );

  expect(options.hooks?.PreToolUse?.[0]?.onFailure).toBe("block");
  const hook = preToolUseHook(options);

  const decision = async (tool: string, input: object) =>
    (
      (await hook(
        {
          hook_event_name: "PreToolUse",
          tool_name: tool,
          tool_input: input,
          session_id: "x",
          transcript_path: "x",
          cwd: workspace,
          tool_use_id: "x",
        },
        "x",
        { signal: c.signal },
      )) as any
    ).hookSpecificOutput?.permissionDecision;

  assert.equal(await decision("Read", { file_path: token }), "deny");
  assert.equal(await decision("Read", { file_path: "link" }), "deny");
  assert.equal(await decision("Write", { file_path: token }), "deny");
  assert.equal(await decision("Grep", { pattern: "x", path: data }), "deny");
  assert.equal(await decision("Glob", { pattern: "*", path: data }), "deny");
  assert.equal(await decision("Read", { file_path: "own.txt" }), undefined);
  assert.equal(await decision("Edit", { file_path: "own.txt" }), undefined);
  assert.equal(await decision("Grep", { pattern: "x" }), undefined);
});

test("a task's attachments and published visuals are readable and fixed, and its visual staging folder writable: rules, the sandbox's write list and the hook", async () => {
  const { c, workspace } = await context();
  const folder = c.attachments;
  const { staging, published } = c.visuals;

  setClaudeOptions(c.task, {
    permission_mode: "bypassPermissions",
    claude_policy: {
      ...resolveClaudePolicy(claudeOverrideDefaults),
      sandbox: true,
    },
  });

  await mkdir(folder, { recursive: true });

  const options = await claudeTurnOptions(
    c,
    fakeClaudePath,
    new AbortController(),
  );

  assert.deepEqual(options.additionalDirectories, [c.taskFolder]);

  assert.deepEqual(options.sandbox?.filesystem, {
    denyWrite: [folder, published],
  });

  expect(options.settings).toMatchObject({
    permissions: {
      allow: expect.arrayContaining([
        `Edit(/${staging}/**)`,
        `Write(/${staging}/**)`,
      ]),
      deny: [
        expect.stringMatching(/^Read/),
        `Edit(/${folder}/**)`,
        `Write(/${folder}/**)`,
        `Edit(/${published}/**)`,
        `Write(/${published}/**)`,
      ],
    },
  });

  assert.equal(
    await editDecision(options, "Write", join(published, "1-1.svg")),
    "deny",
  );

  // Plan mode asks for every write despite the allow rule, so the service
  // approves staged files and asks for the rest.
  c.input = async () => ({ approved: false });

  const write = (path: string) =>
    askPermission(options, c.signal, "Write", { file_path: path });

  assert.equal((await write(join(staging, "chart.svg"))).behavior, "allow");
  assert.equal((await write(join(workspace, "a.ts"))).behavior, "deny");

  const file = join(folder, "1-note.txt");
  await writeFile(file, "note");
  await symlink(file, join(workspace, "note-link"));

  assert.equal(
    await editDecision(options, "Write", join(folder, "new")),
    "deny",
  );

  assert.equal(await editDecision(options, "NotebookEdit", file), "deny");
  assert.equal(await editDecision(options, "Edit", "note-link"), "deny");
  assert.equal(await editDecision(options, "Read", file), undefined);
  assert.equal(await editDecision(options, "Edit", "a.ts"), undefined);
});

/** The PreToolUse hook's decision for a file tool, with paths from the workspace. */
async function editDecision(options: Options, tool: string, path: string) {
  const input =
    tool === "NotebookEdit" ? { notebook_path: path } : { file_path: path };

  assert.ok(options.cwd);

  const output = (await preToolUseHook(options)(
    {
      hook_event_name: "PreToolUse",
      tool_name: tool,
      tool_input: input,
      session_id: "x",
      transcript_path: "x",
      cwd: options.cwd,
      tool_use_id: "x",
    },
    "x",
    { signal: new AbortController().signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string } };

  return output.hookSpecificOutput?.permissionDecision;
}

test("PostToolUse flags a command in a task whose folder has no Git", async () => {
  const { c, workspace } = await context();
  c.task.no_git = true;

  const options = await claudeTurnOptions(
    c,
    fakeClaudePath,
    new AbortController(),
  );

  await options.hooks?.PostToolUse?.[0]?.hooks[0]?.(
    {
      hook_event_name: "PostToolUse",
      tool_name: "Bash",
      tool_input: { command: "ls" },
      tool_response: { stdout: "" },
      session_id: "session-test",
      transcript_path: "transcript-test",
      cwd: workspace,
      tool_use_id: "bash",
    },
    "bash",
    { signal: c.signal },
  );

  expect(c.editUnrecorded).toHaveBeenCalledWith(undefined, "command");
});

test("write-profile shell commands require human decision and cannot use edited approval payloads", async () => {
  const { c } = await context();
  c.task.worker_profile = "implementer";

  setClaudeOptions(c.task, {
    claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
  });

  setClaudeOptions(c.task, { permission_mode: "default" });
  let options: Options | undefined;

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  await provider.run(c, "Implement");
  const command = { command: "npm test" };

  const denied = await askPermission(options, c.signal, "Bash", command);
  assert.equal(denied.behavior, "deny");

  c.input = async () => ({
    approved: true,
    input: { command: "other command" },
  });

  const approved = await askPermission(options, c.signal, "Bash", command);
  assert.equal(approved.behavior, "allow");
  assert.deepEqual((approved as any).updatedInput, command);
  // MCP tools follow the same approval routing as shell commands.
  const tool = { query: "status" };

  const mcp = await askPermission(options, c.signal, "mcp__server__tool", tool);
  assert.equal(mcp.behavior, "allow");
  assert.deepEqual((mcp as any).updatedInput, tool);
});

test("permission answers say whether a person decided, and only the user answers calls Auto mode did not check", async () => {
  const { c } = await context();
  c.task.worker_profile = "implementer";
  setClaudeOptions(c.task, { permission_mode: "auto" });
  let options: Options | undefined;

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  await provider.run(c, "Implement");
  assert.equal(options?.askWhenAutoModeCannotCheck, true);
  const command = { command: "npm test" };
  const input = vi.fn();
  c.input = input;

  const classified = async (
    answer: Awaited<ReturnType<typeof c.input>>,
    autoModeUnchecked?: true,
  ) => {
    input.mockResolvedValueOnce(answer);

    const result = await askPermission(
      options,
      c.signal,
      "Bash",
      command,
      autoModeUnchecked,
    );

    return result.decisionClassification;
  };

  assert.equal(
    await classified({ approved: true, authority: "user" }),
    "user_temporary",
  );

  assert.equal(
    await classified({ approved: false, authority: "user" }),
    "user_reject",
  );

  assert.equal(
    await classified({ approved: true, authority: "parent" }),
    "config",
  );

  expect(input).toHaveBeenLastCalledWith(
    "Bash",
    command,
    c.signal,
    undefined,
    undefined,
  );

  await classified({ approved: true, authority: "user" }, true);

  expect(input).toHaveBeenLastCalledWith(
    "Bash",
    command,
    c.signal,
    expect.objectContaining({
      description: expect.stringContaining("safety check did not run"),
    }),
    "user",
  );

  const plan = await askPermission(
    options,
    c.signal,
    "mcp__subx__update_plan",
    {},
  );

  assert.equal(plan.decisionClassification, "config");
});

test("Claude forwards each native permission mode and reserves bypass opt-in for bypassPermissions", async () => {
  const { c } = await context();
  c.task.worker_profile = "implementer";

  setClaudeOptions(c.task, {
    claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
  });

  let options: Options | undefined;

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  for (const mode of [
    "default",
    "acceptEdits",
    "plan",
    "dontAsk",
    "auto",
    "bypassPermissions",
  ] as const) {
    setClaudeOptions(c.task, { permission_mode: mode });
    await provider.run(c, "Implement");
    assert.ok(options);
    assert.equal(options.permissionMode, mode);

    assert.equal(
      options.allowDangerouslySkipPermissions,
      mode === "bypassPermissions" ? true : undefined,
    );

    assert.equal(options.allowedTools, undefined);
  }
});

test("review and research omit plan exit while implementation keeps plan approvals", async () => {
  const { c } = await context();
  let options: Options | undefined;

  setClaudeOptions(c.task, {
    permission_mode: "plan",
    claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
  });

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  for (const profile of ["researcher", "reviewer", "implementer"] as const) {
    c.task.worker_profile = profile;
    await provider.run(c, "Work");
    assert.ok(options?.disallowedTools);
    assert.deepEqual(options.tools, { type: "preset", preset: "claude_code" });

    const prompt = options.systemPrompt as { append: string };
    assert.match(prompt.append, /Follow the configured native permission mode/);
    assert.equal(options.permissionMode, "plan");

    assert.equal(
      options.disallowedTools.includes("ExitPlanMode"),
      profile !== "implementer",
    );
  }
});

test("unresolved SDK edits ask the configured decision maker and preserve the original input", async () => {
  const { c } = await context();
  c.task.worker_profile = "implementer";

  setClaudeOptions(c.task, {
    claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
  });

  setClaudeOptions(c.task, { permission_mode: "default" });
  let options: Options | undefined;

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  await provider.run(c, "Implement");

  for (const tool of ["Edit", "Write"]) {
    const input = { file_path: "a.ts", content: "approved contents" };

    const denied = await askPermission(options, c.signal, tool, input);
    assert.equal(denied.behavior, "deny");

    let requested: unknown;

    c.input = async (name, payload) => {
      requested = { name, payload };

      return {
        approved: true,
        input: { file_path: "/tmp/another-file", content: "substitution" },
      };
    };

    const allowed = await askPermission(options, c.signal, tool, input);
    assert.deepEqual(requested, { name: tool, payload: input });
    assert.equal(allowed.behavior, "allow");
    assert.deepEqual((allowed as any).updatedInput, input);
    c.input = async () => ({ approved: false });
  }
});

test("only Claude's own question tool takes answers; other requests stay permissions", async () => {
  for (const tool of [
    "Bash",
    "Edit",
    "mcp__server__AskUserQuestion",
    "Skill",
  ]) {
    assert.equal(claudeTaskPolicy.inputKind(tool), "permission");
  }

  assert.equal(claudeTaskPolicy.inputKind("AskUserQuestion"), "question");

  const { c } = await context();
  let options: Options | undefined;

  const provider = new ClaudeAgentProvider(
    captureOptions((value) => {
      options = value;
    }),
    readyClaudeCli,
  );

  await provider.run(c, "Ask");
  const question = { questions: [{ question: "Which approach?" }] };

  c.input = async () => ({
    approved: true,
    input: { answers: { "Which approach?": "The first" } },
  });

  const answered = await askPermission(
    options,
    c.signal,
    "AskUserQuestion",
    question,
  );

  assert.equal(answered.behavior, "allow");

  assert.deepEqual((answered as any).updatedInput, {
    ...question,
    answers: { "Which approach?": "The first" },
  });
});
