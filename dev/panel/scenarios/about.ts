import type { AboutInfo } from "../../../src/core/shared/about/types.ts";
import type {
  ModelChoice,
  ProviderReadiness,
} from "../../../src/core/shared/providers/types.ts";
import { roles } from "../../../src/core/shared/tasks/model.ts";

const previewCodexReadiness = {
  ready: true,
  details: {
    version: "0.172.0",
    minimum_version: "0.172.0",
    executable: "/opt/homebrew/Caskroom/codex/0.172.0/bin/codex",
  },
} satisfies ProviderReadiness;

export const previewAbout = (
  claude: ProviderReadiness,
  behind: boolean,
): AboutInfo => ({
  build: {
    version: "0.2.0",
    built_at: "2026-11-08T09:30:00.000Z",
    commit: "d9f4c3a7b812e6a05df9d82b4ca9135e670abc12",
    dirty: true,
    sdks: [
      { name: "@anthropic-ai/claude-agent-sdk", version: "0.3.328" },
      { name: "@modelcontextprotocol/sdk", version: "1.32.2" },
      { name: "@modelcontextprotocol/ext-apps", version: "1.7.5" },
    ],
  },
  installation: "checkout",
  runtime: {
    node: "24.21.0",
    platform: "darwin",
    arch: "arm64",
    launcher: "stdio",
    data_directory: "/Users/avery/.local/share/subagent-platform",
  },
  providers: {
    claude: {
      displayName: "Claude",
      cliName: "Claude Code",
      readiness: claude,
      updateUrl: "https://code.claude.com/docs/en/setup#update-claude-code",
      recommended: { version: "2.1.328", behind },
      upgrade: {
        installation: "Homebrew (stable)",
        command: "'/opt/homebrew/bin/brew' upgrade --cask claude-code",
        note: "Run in a terminal after delegated turns finish, then recheck.",
      },
    },
    codex: {
      displayName: "Codex",
      cliName: "Codex",
      readiness: previewCodexReadiness,
      updateUrl:
        "https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-codex-update",
      recommended: { version: "0.172.0", behind: false },
      upgrade: {
        installation: "Homebrew",
        command: "'/opt/homebrew/bin/brew' upgrade --cask codex",
        note: "Run in a terminal after delegated turns finish, then recheck.",
      },
    },
  },
});

const luna = {
  value: "gpt-6-luna",
  resolvedModel: "gpt-6-luna",
  displayName: "6 Luna",
  description: "Fixture model",
  supportsEffort: true,
  supportedEffortLevels: ["low"],
  resolvedEffort: "low",
} satisfies ModelChoice;

/** Like the service, a read that omits the catalog lists no models. */
export const catalogRead = <T extends object>(
  catalog: unknown,
  workers: T[],
) =>
  catalog === "omit"
    ? workers.map((worker) => ({ ...worker, models: undefined }))
    : workers;

export const previewCodexWorker = {
  provider: "codex",
  profiles: [...roles],
  readiness: previewCodexReadiness,
  models: [{ ...luna, value: "default", displayName: "Default" }, luna],
  capabilities: {
    interrupt: true,
    session_continue: true,
    interactive_input: true,
    cost_budget: false,
  },
};
