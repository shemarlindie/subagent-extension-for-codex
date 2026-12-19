import {
  folderTrustHelp,
  type FolderDecision,
  type FolderTrust,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

/** The folder's trust, and the folder it comes from when inherited. */
const TrustStatus = ({ trust }: { trust: FolderTrust }) => (
  <Text>
    Current status: {trust.effective ?? "undecided"}
    {trust.source && trust.source !== trust.repository
      ? ` (inherited from ${trust.source})`
      : ""}
  </Text>
);

type Choice = FolderDecision["choice"];

type TrustActionsProps = {
  /** The trust being changed, once it is read. */
  trust: FolderTrust | undefined;
  labels: Record<Choice, string>;
  /** Holds the choices while one is being saved. */
  saving?: boolean;
  onChoose: (decision: FolderDecision) => unknown;
  onCancel: () => unknown;
};

/** Cancel, then a button for each choice, which records the trust it saw. */
export function TrustActions({
  trust,
  labels,
  saving = false,
  onChoose,
  onCancel,
}: TrustActionsProps) {
  const { busy } = view().state;

  return (
    <Actions>
      <Action
        id="folder-cancel"
        label="Cancel"
        quiet
        disabled={busy || saving}
        onPress={onCancel}
      />
      {trust &&
        (["untrusted", "trusted"] as const).map((choice) => (
          <Action
            id={`folder-${choice}`}
            label={labels[choice]}
            primary={choice === "trusted"}
            disabled={busy || saving}
            onPress={() =>
              onChoose({
                repository: trust.repository,
                version: trust.version,
                choice,
              })
            }
          />
        ))}
    </Actions>
  );
}

type FolderTrustProps = {
  name: string;
  repository: string;
  trust?: FolderTrust;
};

/** Show the full folder and the consequences before the user chooses. */
export function FolderTrustDetails({
  name,
  repository,
  trust,
}: FolderTrustProps) {
  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="column" gap="xs">
        <Text weight="semibold">Trust this folder?</Text>
        <Help>{folderTrustHelp}</Help>
      </Box>
      <Card appearance="outline">
        <Text weight="medium">{name}</Text>
        <Text mono size="footnote">
          {repository}
        </Text>
        {trust && <TrustStatus trust={trust} />}
      </Card>
    </Box>
  );
}
