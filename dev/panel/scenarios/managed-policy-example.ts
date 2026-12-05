import type { ProviderPolicy } from "../../../src/core/shared/providers/types.ts";

export const managedPolicyExample = {
  claude: {
    managed: true,
    source: "console",
    blocked: [
      {
        value: "auto",
        fallback: "default",
        reason: "Disabled by managed policy",
      },
      {
        value: "bypassPermissions",
        fallback: "default",
        reason: "Disabled by managed policy",
      },
    ],
    available_models: ["sonnet", "haiku"],
    available_models_match: "prefix",
    default_model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
    default_effort: "low",
    max_effort: "medium",
    prompts_denied: true,
    notes: [{ label: "Hooks", detail: "Only managed hooks run." }],
  },
  codex: {
    managed: true,
    default_model: { id: "gpt-6-luna", name: "GPT-6 Luna" },
    default_effort: "low",
    blocked: [
      {
        value: "full-access",
        reason:
          "Managed policy does not allow the danger-full-access sandbox mode.",
      },
    ],
    notes: [],
  },
} satisfies Record<"claude" | "codex", ProviderPolicy>;
