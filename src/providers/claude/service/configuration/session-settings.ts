import type { Settings } from "@anthropic-ai/claude-agent-sdk";

import { errorCategory } from "../../../../core/service/platform/logging/error-metadata.ts";
import { logEvent } from "../../../../core/service/platform/logging/logger.ts";
import type { ClaudePermissionMode } from "../../shared/permissions.ts";

/**
 * How long Claude Code may take to report its settings at startup. It gives up
 * on a hung managed policy fetch after about 30 seconds and carries on, as a task
 * should too, so this has to outlast that.
 */
export const READ_TIMEOUT_MS = 45_000;

/** What `getSettings` returns. The SDK has it at runtime, without declaring it. */
export type SessionSettings = {
  effective: Settings;
  sources?: { source: string; settings: Settings }[];
  /** What the session will run, after settings, policy and caps. */
  applied?: { model: string; effort: string | null };
};

export type SettingsReader = { getSettings?(): Promise<SessionSettings> };

/** A session's own settings, or nothing when it can't report them in time. */
export async function readSessionSettings(session: SettingsReader) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      session.getSettings?.(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Timed out")),
          READ_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    // A warning, as a refused start also lands here and reports its own cause.
    logEvent("warn", "provider.settings_read_failed", {
      error_type: error instanceof Error ? error.name : "NonError",
      error_category: errorCategory(error),
    });

    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Managed policy as the session sees it, whichever source it came from. */
export const policySettings = (settings: SessionSettings | undefined) =>
  settings?.sources?.find(({ source }) => source === "policySettings")
    ?.settings;

/** Whether these settings turn the mode off, such as policy or merged settings. */
export function settingsBlockMode(
  mode: ClaudePermissionMode,
  settings: Settings | undefined,
) {
  if (mode === "bypassPermissions") {
    return !!settings?.permissions?.disableBypassPermissionsMode;
  }

  return (
    mode === "auto" &&
    !!(settings?.disableAutoMode ?? settings?.permissions?.disableAutoMode)
  );
}
