import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import type { InputPresentation } from "../../../../core/shared/tasks/model.ts";
import {
  storedOptions,
  type PermissionProfile,
} from "../../shared/settings.ts";
import type { PatchFile } from "./file-approvals.ts";

const questions = z.array(
  z.object({
    id: z.string(),
    question: z.string(),
    header: z.string(),
    isSecret: z.boolean(),
    options: z
      .array(z.object({ label: z.string(), description: z.string() }))
      .nullish(),
  }),
);

async function askQuestion(
  ctx: RunContext,
  requested: unknown,
  signal: AbortSignal,
) {
  const parsed = questions.parse(requested);

  const rows = parsed.map((row) =>
    parsed.some(
      (other) => other.id !== row.id && other.question === row.question,
    )
      ? { ...row, question: row.question + " (" + row.id + ")" }
      : row,
  );

  if (rows.some((row) => row.isSecret)) {
    throw new Error("Secret input cannot be stored in task history.");
  }

  const response = await ctx.input(
    "AskUserQuestion",
    {
      questions: rows.map((row) => ({
        ...row,
        options: row.options ?? [],
        multiSelect: false,
      })),
    },
    signal,
    undefined,
    "parent_agent",
  );

  if (!response.approved) return { answers: {} };

  const answers = z
    .record(z.string(), z.string())
    .parse(response.input?.answers);

  return {
    answers: Object.fromEntries(
      rows.flatMap((row) => {
        const answer = Object.hasOwn(answers, row.question)
          ? answers[row.question]
          : undefined;

        return answer === undefined ? [] : [[row.id, { answers: [answer] }]];
      }),
    ),
  };
}

function interactiveProfile(mode: PermissionProfile) {
  return mode === "ask" || mode === "auto";
}

/** Asks the task's decider to answer a native request. */
export async function nativeInput(
  ctx: RunContext,
  method: string,
  params: Record<string, unknown>,
  signal: AbortSignal,
  mode: PermissionProfile,
  files?: PatchFile[],
) {
  const approve: Approve = async (tool, input, presentation, human) => {
    const options = storedOptions.parse(ctx.task.provider_options?.codex);

    const { approved } = await ctx.input(
      tool,
      input,
      signal,
      { ...presentation, approveLabel: "Approve once" },
      human ? "user" : options.approval_decider,
    );

    return approved;
  };

  if (method === "mcpServer/elicitation/request") {
    return approveMcpTool(approve, params);
  }

  if (method === "item/tool/requestUserInput") {
    return askQuestion(ctx, params.questions, signal);
  }

  if (method === "item/permissions/requestApproval") {
    // The worker uses one-time command and patch approvals, never turn-wide grants.
    return { permissions: {}, scope: "turn" };
  }

  if (method === "item/fileChange/requestApproval") {
    if (!interactiveProfile(mode) || !files?.length || params.grantRoot) {
      return { decision: "decline" };
    }

    const targets = files.map(({ kind, path }) =>
      kind.type === "update" && kind.move_path
        ? "move " + path + " to " + kind.move_path
        : kind.type + " " + path,
    );

    const approved = await approve(
      "Codex file change",
      { files, reason: params.reason },
      { description: targets.join(", ") },
    );

    return { decision: approved ? "accept" : "decline" };
  }

  if (method !== "item/commandExecution/requestApproval") {
    throw new Error("Unsupported native request.");
  }

  return approveCommand(approve, params, mode);
}

type Approve = (
  tool: string,
  input: Record<string, unknown>,
  presentation: Omit<InputPresentation, "approveLabel">,
  human?: boolean,
) => Promise<boolean>;

/** Only native one-time tool confirmations fit a task permission request. */
async function approveMcpTool(
  approve: Approve,
  params: Record<string, unknown>,
) {
  const confirmation = z
    .object({
      mode: z.literal("form"),
      serverName: z.string(),
      message: z.string(),
      requestedSchema: z.object({
        type: z.literal("object"),
        properties: z.strictObject({}),
        required: z.tuple([]).optional(),
      }),
      _meta: z.object({
        codex_approval_kind: z.literal("mcp_tool_call"),
        tool_name: z.string(),
        codex_sensitive_action: z.unknown().optional(),
        tool_params_display: z
          .array(z.object({ name: z.string(), value: z.unknown() }))
          .nullish(),
      }),
    })
    .safeParse(params);

  if (!confirmation.success) return { action: "decline", content: null };
  const { serverName, message, _meta } = confirmation.data;
  const args = _meta.tool_params_display ?? [];

  // Name the server and tool only when Codex's message does not already.
  const target =
    message.includes(serverName) && message.includes(_meta.tool_name)
      ? []
      : [
          { name: "Server", value: serverName },
          { name: "Tool", value: _meta.tool_name },
        ];

  const approved = await approve(
    "Codex MCP tool",
    {
      server: serverName,
      tool: _meta.tool_name,
      ...(_meta.tool_params_display && {
        arguments: _meta.tool_params_display,
      }),
    },
    {
      description: message,
      details: [
        ...target,
        ...args.map(({ name, value }) => ({
          name,
          value: typeof value === "string" ? value : JSON.stringify(value),
        })),
      ],
    },
    !!_meta.codex_sensitive_action,
  );

  return approved
    ? { action: "accept", content: {} }
    : { action: "decline", content: null };
}

async function approveCommand(
  approve: Approve,
  params: Record<string, unknown>,
  mode: PermissionProfile,
) {
  const command = z
    .object({
      kind: z.enum(["command", "humanCommand", "writeStdin"]),
      command: z.string().nullish(),
      cwd: z.string().nullish(),
      networkApprovalContext: z
        .object({ host: z.string().min(1), protocol: z.string() })
        .nullish(),
      availableDecisions: z.array(z.unknown()).nullish(),
    })
    .parse(params);

  const denied =
    command.availableDecisions &&
    !command.availableDecisions.includes("decline")
      ? "cancel"
      : "decline";

  // Read-only workers cannot approve an escape, even when a command requires a human.
  if (
    (!command.command && !command.networkApprovalContext) ||
    !(
      interactiveProfile(mode) ||
      (mode === "full-access" && command.kind === "humanCommand")
    ) ||
    (command.availableDecisions &&
      !command.availableDecisions.includes("accept"))
  ) {
    return { decision: denied };
  }

  const approved = await approve(
    "Codex command",
    {
      command: command.command,
      cwd: command.cwd,
      reason: params.reason,
      ...(command.networkApprovalContext && {
        network: command.networkApprovalContext,
      }),
      ...(params.additionalPermissions != null && {
        permissions: params.additionalPermissions,
      }),
    },
    {
      description:
        command.command ??
        "Allow network access to " + command.networkApprovalContext?.host + "?",
      ...(denied === "cancel" && {
        formMessage: "Denying this request stops the turn.",
      }),
    },
    command.kind === "humanCommand",
  );

  return { decision: approved ? "accept" : denied };
}
