import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

import {
  runStdioProxy,
  type ForwardTool,
} from "../../../core/service/platform/server/stdio-proxy.ts";
import {
  installRoot,
  packagePath,
} from "../../../core/service/platform/service/runtime.ts";
import { unwrapToolReply } from "../../../core/shared/panel/tool-reply.ts";

import "../../../providers/register.ts";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { codexHost } from "./host.ts";
import {
  composerMentionsEnabled,
  mentionSearchToolName,
  mentionTestModeEnv,
  registerMentions,
  resolveMentionSearchEnv,
  searchAgentMentions,
  type MentionSearchResult,
} from "./mentions.ts";

/** Registers composer mentions on the proxy while they are enabled. */
async function extendWithMentions(server: McpServer, forwardTool: ForwardTool) {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Temporary feature gate.
  if (!composerMentionsEnabled) return [];

  let mentionSearchEnv = resolveMentionSearchEnv(process.env, {}, installRoot);

  try {
    const envFile = await readFile(packagePath(".env"), "utf8");

    mentionSearchEnv = resolveMentionSearchEnv(
      process.env,
      parseEnv(envFile),
      installRoot,
    );
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw error;
    }
  }

  registerMentions(
    server,
    async (query) =>
      mentionSearchEnv[mentionTestModeEnv] === "1"
        ? searchAgentMentions(query, [], mentionSearchEnv)
        : unwrapToolReply<MentionSearchResult>(
            await forwardTool(mentionSearchToolName, { query }),
          ),
    mentionSearchEnv,
  );

  return [mentionSearchToolName];
}

await runStdioProxy({
  host: codexHost,
  name: "subagent-extension-for-codex",
  extend: extendWithMentions,
});
