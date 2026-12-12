import {
  folderTrustHelp,
  type FolderDecision,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

type FolderTrustPromptProps = {
  /** The project being managed. Task starts leave it out. */
  repository?: string;
  prompt: Partial<TrustPrompt>;
  onChoose: (decision: FolderDecision) => unknown;
  onCancel: () => void;
  onRetry?: () => unknown;
};

/** Asks whether Codex may trust a folder, before a task or from its project. */
export function FolderTrustPrompt({
  repository,
  prompt,
  onChoose,
  onCancel,
  onRetry,
}: FolderTrustPromptProps) {
  const { busy } = view().state;
  const { folder_trust: trust, error } = prompt;
  const starting = repository === undefined;

  const labels = {
    trusted: starting ? "Trust folder and start" : "Trust folder",
    untrusted: starting ? "Keep untrusted and start" : "Mark untrusted",
  };

  return (
    <Card tone="info">
      <Text weight="semibold">
        {starting ? "Trust this folder in Codex?" : "Codex folder trust"}
      </Text>
      <Text mono size="footnote" wrap="truncate-middle">
        {repository ?? trust?.repository ?? ""}
      </Text>
      {trust && (!starting || error) && (
        <Text>
          Current status: {trust.effective ?? "undecided"}
          {trust.source && trust.source !== trust.repository
            ? ` (inherited from ${trust.source})`
            : ""}
        </Text>
      )}
      <Help>{folderTrustHelp}</Help>
      {error && <Failure>{error}</Failure>}
      {!trust && !error && <Help>Reading folder trust…</Help>}
      <Actions>
        <Action
          id="folder-cancel"
          label="Cancel"
          quiet
          disabled={busy}
          onPress={onCancel}
        />
        {trust &&
          (["untrusted", "trusted"] as const).map((choice) => (
            <Action
              id={`folder-${choice}`}
              label={labels[choice]}
              disabled={busy}
              onPress={() =>
                onChoose({
                  repository: trust.repository,
                  version: trust.version,
                  choice,
                })
              }
            />
          ))}
        {!trust && error && onRetry && (
          <Action id="folder-retry" label="Retry" onPress={onRetry} />
        )}
      </Actions>
    </Card>
  );
}
