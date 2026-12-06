import type { Settings } from "@anthropic-ai/claude-agent-sdk";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import {
  FAMILY_ALIASES,
  flexibleModel,
  isModelVariant,
} from "../../../../core/shared/providers/policy.ts";
import { titleCase } from "../../../../core/shared/text.ts";
import {
  permissionModeName,
  type ClaudePermissionMode,
} from "../../shared/permissions.ts";
import {
  readClaudeTaskOptions,
  type ClaudeEffectiveSettings,
} from "../../shared/task-options.ts";
import {
  policySettings,
  readSessionSettings,
  settingsBlockMode,
  type SettingsReader,
} from "../configuration/session-settings.ts";

/**
 * Whether a session runs the model asked for: `opus[1m]` matches
 * `claude-opus-5-5`, and `claude-opus-5-5-fast` matches `claude-opus-5-5`. An
 * alias can be remapped to any ID, so only another family counts against it.
 */
export function modelHonored(requested: string | undefined, actual: string) {
  if (!requested || flexibleModel(requested)) return true;

  const name = requested.replace(/\[.*\]$/, "");
  const ran = actual.replace(/\[.*\]$/, "");

  if (ran.includes(name) || isModelVariant(name, ran)) return true;

  return (
    FAMILY_ALIASES.includes(name) &&
    !FAMILY_ALIASES.some((family) => ran.includes(family))
  );
}

function modeReason(
  requested: ClaudePermissionMode,
  actual: string,
  policy?: Settings,
) {
  const why = settingsBlockMode(requested, policy)
    ? `Managed policy disables ${permissionModeName(requested)}.`
    : `Claude Code doesn't allow ${permissionModeName(requested)} for this session.`;

  return `Running with ${permissionModeName(actual)}. ${why}`;
}

function modelReason(requested: string, actual: string, policy?: Settings) {
  return policy?.availableModels || policy?.deniedModels
    ? `Running with ${actual}. Managed policy doesn't allow ${requested}.`
    : `Running with ${actual} instead of ${requested}.`;
}

/** Whether policy caps reasoning, for every model or for one. */
const capsEffort = (policy?: Settings) =>
  !!policy?.maxEffortLevel ||
  Object.values(policy?.modelSettings ?? {}).some(
    ({ maxEffortLevel }) => maxEffortLevel,
  );

/**
 * Policy's cap is the likely reason. A per-model cap from the admin
 * console doesn't show in its policy, so other causes read plainly.
 */
const effortReason = (requested: string, actual: string, policy?: Settings) =>
  capsEffort(policy)
    ? `Running with ${titleCase(actual)} reasoning. Managed policy doesn't allow ${titleCase(requested)}.`
    : `Running with ${titleCase(actual)} reasoning instead of ${titleCase(requested)}.`;

const EFFECTIVE_KEYS = ["permission_mode", "model", "effort"] as const;

/**
 * What the session runs where the task asked for something else, or for a
 * Default or flexible model or reasoning.
 */
function runsOtherwise(
  task: RunContext["task"],
  requestedMode: string,
  init: { permissionMode?: string; model: string },
  appliedEffort: string | null | undefined,
) {
  const after: ClaudeEffectiveSettings = {};

  if (init.permissionMode && init.permissionMode !== requestedMode) {
    after.permission_mode = init.permissionMode;
  }

  if (!modelHonored(task.model, init.model) || flexibleModel(task.model)) {
    after.model = init.model;
  }

  if (appliedEffort && appliedEffort !== task.reasoning_effort) {
    after.effort = appliedEffort;
  }

  return after;
}

/**
 * Compares what a session started with to what the task asked for, stores the
 * difference and reports each new one. Claude Code changes these silently when
 * policy rules them out. The requested values stay as the task's record. A
 * Default or flexible choice stores the model and reasoning it ran, for the
 * panel to name, without a report.
 */
export async function recordEffectiveSettings(
  c: RunContext,
  init: { permissionMode?: string; model: string },
  session: SettingsReader,
) {
  const options = readClaudeTaskOptions(c.task);
  const before = options.effective;
  const { model, reasoning_effort: effort } = c.task;

  // Claude Code reports the effort it runs only when asked.
  const settings = await readSessionSettings(session);

  const after = runsOtherwise(
    c.task,
    options.permission_mode,
    init,
    settings?.applied?.effort,
  );

  if (EFFECTIVE_KEYS.every((key) => after[key] === before?.[key])) return;
  const policy = policySettings(settings);

  function report<R extends string>(
    key: keyof ClaudeEffectiveSettings,
    requested: R | undefined,
    why: (requested: R, effective: string, policy?: Settings) => string,
  ) {
    const effective = after[key];
    if (!effective || !requested || effective === before?.[key]) return;
    const setting = key === "effort" ? "reasoning_effort" : key;

    logEvent("info", "provider.settings_limited", {
      setting,
      requested,
      effective,
    });

    c.emit("agent.limited", {
      setting,
      requested,
      effective,
      reason: why(requested, effective, policy),
    });
  }

  report("permission_mode", options.permission_mode, modeReason);
  if (!flexibleModel(model)) report("model", model, modelReason);
  if (effort !== "default") report("effort", effort, effortReason);

  // Stored after the notices. If one fails to save, the next session reports it again.
  c.sessionOption("effective", after);
}
