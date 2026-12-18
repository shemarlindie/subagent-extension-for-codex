import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { ProviderCommand } from "../../../../core/shared/providers/types.ts";
import { slashCommand } from "../../../../core/shared/tasks/conversation/commands.ts";
import type { WorkspaceSkill } from "../configuration/workspace-skills.ts";

// Reserved by the qualified CLI's tui/src/slash_command.rs, including aliases.
const reserved = new Map<string, string>();

for (const [names, reason] of [
  [
    "rename archive delete new resume worktree",
    "Use the panel's task and workspace controls.",
  ],
  ["diff", "Open the Changes tab."],
  ["status pwd cwd usage", "Open task details or Usage in the panel."],
  ["skills", "Type / in the task composer to choose a skill."],
  ["copy mention", "Use the panel's message controls or attach a file."],
  [
    "model permissions plan approve setup-default-sandbox experimental persistent daybreak memories config hooks apps plugins mcp logout",
    "Messages cannot change the task's settings or approvals.",
  ],
  [
    "cd clear fork app side btw dot agents subagents",
    "Messages must stay in the task's workspace and session.",
  ],
  [
    "review recap goal init",
    "The delegated worker does not provide this Codex workflow.",
  ],
  [
    "presets ide keymap vim import voice export raw tui title statusline theme pets pet exit quit",
    "This command requires the Codex client interface.",
  ],
  [
    "daemon rc remote warnings debug-config feedback rollout ps stop clean test-approval debug-m-drop debug-m-update",
    "This command operates the local Codex client or its diagnostics.",
  ],
] as const) {
  for (const name of names.split(" ")) reserved.set(name, reason);
}

const compactCommand: ProviderCommand = {
  name: "compact",
  description: "Summarize the current task conversation",
  argument_hint: "",
  aliases: [],
  builtin: true,
};

function skillCommands(skills: WorkspaceSkill[]) {
  const byName = new Map<string, WorkspaceSkill | null>();

  for (const skill of skills) {
    if (
      skill.name === compactCommand.name ||
      reserved.has(skill.name) ||
      slashCommand("/" + skill.name) !== skill.name
    ) {
      continue;
    }

    byName.set(skill.name, byName.has(skill.name) ? null : skill);
  }

  return byName;
}

export function commandList(skills: WorkspaceSkill[]): ProviderCommand[] {
  const commands = [compactCommand];

  for (const skill of skillCommands(skills).values()) {
    if (skill) {
      commands.push({
        name: skill.name,
        description: skill.description,
        argument_hint: "",
        aliases: [],
        builtin: false,
      });
    }
  }

  return commands;
}

export function commandRefusal(
  name: string,
  builtin: boolean | undefined,
  message?: string,
) {
  if (name === "compact") {
    return message && message.trimEnd() !== "/compact"
      ? "Codex /compact takes no arguments."
      : undefined;
  }

  const refusal = reserved.get(name);
  if (refusal) return refusal;

  if (builtin !== false) {
    return "Select a uniquely named, enabled skill from the task's commands.";
  }

  return undefined;
}

export const textInput = (text: string) => [
  { type: "text", text, text_elements: [] },
];

export function skillInput(
  name: string,
  message: string,
  skills: WorkspaceSkill[],
) {
  const skill = skillCommands(skills).get(name);

  if (!skill) {
    throw new RunError(
      "start_rejected",
      "The selected Codex skill is unavailable or ambiguous. Choose it again.",
    );
  }

  const args = message.slice(name.length + 1).trim();

  return [
    ...textInput(args || "Follow the selected skill."),
    { type: "skill", name: skill.name, path: skill.path },
  ];
}
