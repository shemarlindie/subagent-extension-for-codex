import type {
  FolderDecision,
  TrustPrompt,
} from "../../../core/shared/projects/folder-trust.ts";
import { FolderTrustDialog } from "../projects/folder-trust-dialog.tsx";

interface TaskTrustPromptProps {
  prompt?: TrustPrompt;
  busy: boolean;
  onChoose: (decision: FolderDecision) => void;
  onCancel: () => void;
  restoreFocus: () => HTMLElement | null;
}

export function TaskTrustPrompt({ prompt, ...actions }: TaskTrustPromptProps) {
  if (!prompt) return null;

  return (
    <FolderTrustDialog
      starting
      repository={prompt.folder_trust.repository}
      state={prompt.folder_trust}
      error={prompt.error}
      {...actions}
    />
  );
}
