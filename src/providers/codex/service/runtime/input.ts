import { createHash } from "node:crypto";

import { z } from "zod";

import { storedOptions } from "../../shared/settings.ts";
import type { CodexRuntimeOptions } from "./provider.ts";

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

/** Every response is for this request only. Native permission grants never extend the task profile. */
export const nativeInput: NonNullable<CodexRuntimeOptions["request"]> = async (
  ctx,
  method,
  params,
  id,
  signal,
) => {
  const options = storedOptions.parse(ctx.task.provider_options?.codex);

  const fingerprint = createHash("sha256")
    .update(JSON.stringify([id, method, params]))
    .digest("hex");

  const key = JSON.stringify(id) + "/" + fingerprint;

  if (method === "item/tool/requestUserInput") {
    const parsed = questions.parse(params.questions);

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
      { key, required_decider: "parent_agent" },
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

  if (method === "item/permissions/requestApproval") {
    return { permissions: {}, scope: "turn" };
  }

  if (method === "item/fileChange/requestApproval") {
    return { decision: "decline" };
  }

  if (method !== "item/commandExecution/requestApproval") {
    throw new Error("Unsupported native request.");
  }

  const command = z
    .object({
      kind: z.enum(["command", "humanCommand", "writeStdin"]),
      command: z.string().nullish(),
      cwd: z.string().nullish(),
      availableDecisions: z.array(z.unknown()).nullish(),
    })
    .parse(params);

  const denied =
    command.availableDecisions &&
    !command.availableDecisions.includes("decline")
      ? "cancel"
      : "decline";

  if (
    params.networkApprovalContext ||
    params.additionalPermissions ||
    (command.availableDecisions &&
      !command.availableDecisions.includes("accept"))
  ) {
    return { decision: denied };
  }

  const decider =
    command.kind === "humanCommand" ? "user" : options.approval_decider;

  const response = await ctx.input(
    "Codex command",
    { command: command.command, cwd: command.cwd, reason: params.reason },
    signal,
    {
      description:
        command.command ?? "Codex requests permission for this command.",
      approveLabel: "Approve once",
      ...(denied === "cancel" && {
        formMessage: "Denying this request stops the turn.",
      }),
    },
    { key, required_decider: decider },
  );

  return { decision: response.approved ? "accept" : denied };
};
