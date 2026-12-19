import type {
  HookJSONOutput,
  Options,
  Settings,
} from "@anthropic-ai/claude-agent-sdk";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { workerInstructions } from "../../../../core/service/features/providers/worker-instructions.ts";
import {
  readOnlyRole,
  type InputPresentation,
} from "../../../../core/shared/tasks/model.ts";
import { type ClaudePolicy } from "../../shared/permissions.ts";
import { readClaudeTaskOptions } from "../../shared/task-options.ts";
import { claudeEnvironment } from "../configuration/execution-environment.ts";
import { extensionPluginOff } from "../configuration/extension-plugin.ts";
import {
  adminTokenRule,
  claudeAdminToken,
  deniedFileAccess,
  folderRules,
  writesStaging,
} from "../configuration/file-access.ts";
import { recordClaudeFileEdits } from "./file-edits.ts";
import { isWorkerTool, workerToolNames } from "./worker-tool-names.ts";
import {
  planReminder,
  workerMcpServers,
  workerToolsPrompt,
} from "./worker-tools.ts";

/** The reason shown when a permission prompt is denied without a message. */
function defaultDenialMessage(tool: string) {
  if (tool === "Bash") return "Command denied";

  return ["Edit", "Write"].includes(tool) ? "Edit denied" : "Tool call denied";
}

/** Marks a call that Claude Code sends for approval because Auto mode could not check it. */
const uncheckedPresentation: InputPresentation = {
  description:
    "Auto mode's safety check did not run for this call. Review it before allowing it.",
  approveLabel: "Approve this request once",
};

/** Which Claude Code settings a session loads, and whether their MCP servers join the extension's. */
function settingsOptions(policy: ClaudePolicy) {
  return {
    settingSources: policy.settings_files ? ["user", "project", "local"] : [],
    // Strict MCP config also ignores servers outside settings files, such as
    // `.mcp.json`, user-scope servers and plugins.
    ...(policy.settings_files && policy.user_mcp
      ? {}
      : { strictMcpConfig: true }),
  } satisfies Partial<Options>;
}

/** A PreToolUse denial with its reason. */
const denied = (reason: string): HookJSONOutput => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: reason,
  },
});

/**
 * The SDK options for one turn of a task: its workspace, session, model and
 * budget, and the task's settings. The admin token is denied twice: a
 * settings rule, which the sandbox applies to every program, and a PreToolUse
 * hook for file tools, since managed policy can drop the rule.
 *
 * The worker can read the task folder, including attachments that arrive
 * mid-turn. Deny rules, the sandbox's write list and the hook keep
 * attachments and published visuals read-only. Allow rules let the worker write staged visuals in any mode,
 * and in plan mode, which asks despite them, the service approves.
 */
export async function claudeTurnOptions(
  c: RunContext,
  executable: string,
  /** Stops the process: only when an interrupt doesn't end the turn. */
  abortController: AbortController,
): Promise<Options & { settings: Settings }> {
  const taskOptions = readClaudeTaskOptions(c.task);
  const policy = taskOptions.claude_policy;
  const nativeMode = taskOptions.permission_mode;

  const { workspace } = c.task;
  if (!workspace) throw new Error("The task has no workspace.");
  const adminToken = await claudeAdminToken();
  const attachments = c.attachments;
  const { staging, published } = c.visuals;

  return {
    pathToClaudeCodeExecutable: executable,
    cwd: workspace,
    // Default is what Claude Code runs without a model, which may be set by managed policy.
    ...(c.task.model && c.task.model !== "default"
      ? { model: c.task.model }
      : {}),
    ...(c.task.reasoning_effort && c.task.reasoning_effort !== "default"
      ? { effort: c.task.reasoning_effort as Options["effort"] }
      : {}),
    env: claudeEnvironment(process.env),
    // Settings and managed policy decide the rest of the sandbox.
    sandbox: {
      ...(policy.sandbox ? { enabled: true, failIfUnavailable: true } : {}),
      // An inherited sandbox also needs to protect these folders.
      filesystem: { denyWrite: [attachments, published] },
    },
    additionalDirectories: [c.taskFolder],
    abortController,
    persistSession: true,
    resume: c.task.session_id,
    // Stream frames carry the reply as it's written, and show when the
    // final message ends, the last moment a steer the turn won't take can
    // be withdrawn.
    includePartialMessages: true,
    // Stdin delivery needs Claude Code 2.1.327, above the supported minimum.
    // These settings hold only paths and rules, which are safe as arguments.
    settingsDelivery: "argv",
    settings: {
      bashEditDiffEnabled: true,
      ...(policy.settings_files
        ? { enabledPlugins: await extensionPluginOff(workspace) }
        : {}),
      permissions: {
        allow: [...workerToolNames, ...folderRules(staging)],
        // Inside the sandbox, Claude Code applies these to every program.
        deny: [
          adminTokenRule(adminToken),
          ...folderRules(attachments),
          ...folderRules(published),
        ],
      },
    },
    ...settingsOptions(policy),
    mcpServers: workerMcpServers(c),
    permissionMode: nativeMode,
    ...(nativeMode === "bypassPermissions"
      ? { allowDangerouslySkipPermissions: true }
      : {}),
    tools: { type: "preset", preset: "claude_code" },
    disallowedTools: [
      // It publishes to the signed-in claude.ai account, outside the task.
      "Artifact",
      ...(policy.subagents ? [] : ["Agent", "Task"]),
      ...(readOnlyRole(c.task.worker_profile) ? ["ExitPlanMode"] : []),
    ],
    ...(c.task.budget.max_cost_usd === null
      ? {}
      : {
          maxBudgetUsd: c.task.budget.max_cost_usd - (c.task.cost_usd ?? 0),
        }),
    systemPrompt: {
      type: "preset",
      preset: "claude_code",
      append: workerInstructions(
        c.task,
        "Use AskUserQuestion for questions and the normal permission flow for approvals. Follow the configured native permission mode for tool execution.",
        workerToolsPrompt,
      ),
    },
    hooks: {
      SessionStart: [{ hooks: [planReminder(c)] }],
      PostToolUse: [
        {
          hooks: [
            async (input) => {
              if (input.hook_event_name === "PostToolUse") {
                recordClaudeFileEdits(
                  c,
                  input.tool_name,
                  input.tool_response,
                  c.task.no_git,
                );
              }

              return {};
            },
          ],
        },
      ],
      PreToolUse: [
        {
          // A guard that throws blocks the call instead of letting it run.
          onFailure: "block",
          hooks: [
            async (input): Promise<HookJSONOutput> => {
              if (input.hook_event_name !== "PreToolUse") return {};

              // Subagents share the worker's tools, but the panel shows the worker's own plan and visuals.
              if (input.agent_id && isWorkerTool(input.tool_name)) {
                return denied("Only the main worker uses the panel tools");
              }

              const reason = await deniedFileAccess(
                adminToken,
                { attachments, publishedVisuals: published },
                input.tool_name,
                input.tool_input as Record<string, unknown>,
                workspace,
              );

              return reason ? denied(reason) : {};
            },
          ],
        },
      ],
    },
    // Where Auto mode's safety check cannot run, such as behind a gateway
    // that drops it, Claude Code asks here instead of refusing the call.
    // Claude Code 2.1.348 falls back to a built-in check until February 16,
    // 2027, so these calls start then.
    askWhenAutoModeCannotCheck: true,
    canUseTool: async (tool, input, { signal, autoModeUnchecked }) => {
      // A policy that keeps only managed rules drops the allow rules. The
      // service allows these itself, so Claude Code records that no person
      // answered.
      if (
        isWorkerTool(tool) ||
        (await writesStaging(staging, tool, input, workspace))
      ) {
        return {
          behavior: "allow",
          updatedInput: input,
          decisionClassification: "config",
        };
      }

      // Only a person may answer a call that Auto mode did not check.
      const answer = await c.input(
        tool,
        input,
        signal,
        autoModeUnchecked && uncheckedPresentation,
        autoModeUnchecked && "user",
      );

      const question = tool === "AskUserQuestion";

      // Claude Code treats an allow as a sign that a person is present,
      // unless the answer says the service or parent agent decided.
      const classification =
        answer.authority === "user"
          ? {}
          : { decisionClassification: "config" as const };

      if (!answer.approved) {
        return {
          behavior: "deny",
          message:
            answer.message ??
            (question ? "User declined" : defaultDenialMessage(tool)),
          ...classification,
        };
      }

      return {
        behavior: "allow",
        updatedInput: question ? { ...input, ...answer.input } : input,
        ...classification,
      };
    },
  };
}
