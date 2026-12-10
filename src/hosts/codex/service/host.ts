import type {
  OpenAIUiResourceMetadata,
  OpenAIUiToolMetadata,
} from "@openai/mcp-extensions/server";

import type { AppHostAdapter } from "../../../core/service/platform/host/host-adapter.ts";
import { serverInstructions } from "../../../core/service/platform/host/instructions.ts";
import {
  tool,
  type AnyTool,
} from "../../../core/service/platform/server/tools/definition.ts";
import {
  composerMentionsEnabled,
  mentionSearchSchema,
  mentionSearchToolName,
  registerMentions,
  searchAgentMentions,
} from "./mentions.ts";

const panelTool = "open_subagent_extension_for_codex";

/** Codex: directory and conversation hints, the panel's entrypoints and mentions. */
export const codexHost: AppHostAdapter = {
  id: "codex",
  defaultProvider: "claude",
  // Opts in to sandbox metadata, verified in the public rust-v0.160.0 source.
  capabilities: { experimental: { "codex/sandbox-state-meta": {} } },
  instructions: serverInstructions(
    "Delegate work to Claude without leaving Codex.",
    `Reopen its panel with ${panelTool}(task_id), never another start_task.`,
  ),
  hints(meta) {
    const state = meta?.["codex/sandbox-state-meta"] as
      { sandboxCwd?: unknown } | undefined;

    // Codex core adds threadId. ChatGPT documents its anonymized session field.
    const session = meta?.["openai/session"] ?? meta?.threadId;

    return {
      ...(typeof state?.sandboxCwd === "string"
        ? { directory: state.sandboxCwd }
        : {}),
      ...(typeof session === "string" ? { conversation: session } : {}),
    };
  },
  panel: {
    name: panelTool,
    globalName: "app_open_subagent_extension_for_codex_global",
    // Bump the URI when resource metadata or the panel's tool calls change, to
    // invalidate host caches.
    uri: "ui://subagent-extension-for-codex/app-v8",
    toolMeta: {
      "openai/ui": {
        entrypoints: [{ type: "thread" }],
        preferredModelDisplayMode: "inline",
      } satisfies OpenAIUiToolMetadata,
    },
    globalToolMeta: {
      "openai/ui": {
        entrypoints: [{ type: "global" }],
        preferredModelDisplayMode: "inline",
      } satisfies OpenAIUiToolMetadata,
    },
    resourceMeta: {
      "openai/ui": {
        availableDisplayModes: ["inline", "fullscreen"],
        preferredDisplayMode: "inline",
      } satisfies OpenAIUiResourceMetadata,
      "openai/widgetCSP": { connect_domains: [], resource_domains: [] },
    },
    taskToolMeta: { "openai/ui": { preferredModelDisplayMode: "inline" } },
  },
  tools({ c }): Record<string, AnyTool> {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Temporary feature gate.
    if (!composerMentionsEnabled) return {};

    return {
      // The composer calls this. The stdio proxy and `register` list it
      // with the mention extension metadata.
      [mentionSearchToolName]: tool({
        readOnly: true,
        description:
          "Search for the configured Claude provider in the composer mention picker.",
        schema: mentionSearchSchema,
        run: ({ query }) => searchAgentMentions(query, c.workers()),
      }),
    };
  },
  register(server, c) {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Temporary feature gate.
    if (!composerMentionsEnabled) return;

    registerMentions(server, (query) =>
      searchAgentMentions(query, c.workers()),
    );
  },
};
