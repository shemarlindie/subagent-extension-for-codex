import {
  variableKey,
  workerEnvironment,
} from "../../../../core/service/platform/service/environment.ts";

/** The service environment for Claude Code, without private variables. */
export function claudeEnvironment(
  source: NodeJS.ProcessEnv,
  platform = process.platform,
): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(workerEnvironment(source, platform)).filter(
        ([name]) => !variableKey(name, platform).startsWith("OPENAI_"),
      ),
    ),
    // A refusal otherwise ends with stderr alone, without its reason code.
    CLAUDE_CODE_STARTUP_FAILURE_RESULTS: "1",
    // Names this client. Replaces the SDK default and any inherited value.
    CLAUDE_CODE_ENTRYPOINT: "subagent-platform",
  };
}
