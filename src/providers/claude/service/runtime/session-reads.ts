import { PassThrough } from "node:stream";

import {
  query,
  type Options,
  type Query,
} from "@anthropic-ai/claude-agent-sdk";

import { within } from "../../../../core/service/platform/timeout.ts";
import { claudeEnvironment } from "../configuration/execution-environment.ts";
import {
  READ_TIMEOUT_MS,
  type SettingsReader,
} from "../configuration/session-settings.ts";

/** Run a bounded control read without submitting a turn or loading tools, hooks or MCP servers. */
export async function withReadSession<T>(
  launch: typeof query,
  settingsFiles: boolean,
  options: Options,
  read: (session: Query & SettingsReader) => Promise<T>,
  partial?: (error: unknown) => T,
) {
  const abortController = new AbortController();
  const prompt = new PassThrough({ objectMode: true });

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
      // Stdin delivery needs Claude Code 2.1.327, above the supported minimum.
      settingsDelivery: "argv",
      strictMcpConfig: true,
      mcpServers: {},
      tools: [],
      ...options,
    },
  }) as Query & SettingsReader;

  try {
    const result = within(
      Promise.resolve().then(() => read(session)),
      "Claude Code didn't answer in time",
      READ_TIMEOUT_MS,
      () => abortController.abort(),
    );

    return await (partial ? result.catch(partial) : result);
  } finally {
    prompt.end();
    session.close();
  }
}
