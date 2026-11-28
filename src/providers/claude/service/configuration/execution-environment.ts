import {
  isServiceVariable,
  variableKey,
} from "../../../../core/service/platform/service/environment.js";

/**
 * Delegated sessions never receive the extension's own variables, including
 * its listener `PORT`, or the OpenAI variables Codex may pass.
 */
function privateVariable(name: string, platform: NodeJS.Platform) {
  const key = variableKey(name, platform);

  return (
    key === "PORT" ||
    isServiceVariable(name, platform) ||
    key.startsWith("OPENAI_")
  );
}

/** The service environment for Claude Code, without private variables. */
export function claudeEnvironment(
  source: NodeJS.ProcessEnv,
  platform = process.platform,
): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(source).filter(
        ([name, value]) =>
          value !== undefined && !privateVariable(name, platform),
      ),
    ),
    // A refusal otherwise ends with stderr alone, without its reason code.
    CLAUDE_CODE_STARTUP_FAILURE_RESULTS: "1",
    // Names this client. Replaces the SDK default and any inherited value.
    CLAUDE_CODE_ENTRYPOINT: "subagent-platform",
  };
}
