import {
  query,
  type Options,
  type Query,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";

import { claudeEnvironment } from "../configuration/execution-environment.ts";
import {
  READ_TIMEOUT_MS,
  type SettingsReader,
} from "../configuration/session-settings.ts";

/**
 * Starts the native harness without submitting a turn or granting tools, to
 * read what a task's session would offer. It loads settings as a task does,
 * without running their hooks or MCP servers. `timeout` rejects and stops the
 * process when Claude Code is slower than a task would wait. Close it after
 * reading.
 */
export function turnlessSession(
  launch: typeof query,
  settingsFiles: boolean,
  options: Options,
) {
  const abortController = new AbortController();
  let release!: () => void;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  // eslint-disable-next-line require-yield -- an open prompt stream that never sends a turn
  const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
    await pending;
  })();

  const session = launch({
    prompt,
    options: {
      // Match the task environment and the user's settings-file policy.
      env: claudeEnvironment(process.env),
      abortController,
      persistSession: false,
      settingSources: settingsFiles ? ["user", "project", "local"] : [],
      // Reading must not run the user's settings-file hooks on every refresh.
      settings: { disableAllHooks: true },
      strictMcpConfig: true,
      mcpServers: {},
      tools: [],
      ...options,
    },
  }) as Query & SettingsReader;

  // Claude Code answers only once its managed policy fetch settles, so this
  // waits as long as a task would.
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abortController.abort();
      reject(new Error("Claude Code didn't answer in time"));
    }, READ_TIMEOUT_MS);
  });

  return {
    session,
    timeout,
    close() {
      clearTimeout(timer);
      release();
      session.close();
    },
  };
}
