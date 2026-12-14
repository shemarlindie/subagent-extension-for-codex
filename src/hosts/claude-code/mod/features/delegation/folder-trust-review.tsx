import {
  type FolderDecision,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { projectDisplayName } from "../../../../../panel/features/projects/selectors.ts";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import {
  FolderTrustDetails,
  TrustActions,
} from "../projects/folder-trust-prompt.tsx";

type TrustProps = { prompt: TrustPrompt };

/** The folder a start is waiting on, by name. */
const folderName = ({ folder_trust }: TrustPrompt) =>
  projectDisplayName({ repository: folder_trust.repository });

/** Tells a form that its start waits on folder trust, and opens the review. */
export function TrustNotice({
  prompt,
  onReview,
}: TrustProps & { onReview: () => unknown }) {
  return (
    <Card appearance="outline">
      <Text weight="medium">Review folder trust</Text>
      <Text>
        Codex ignores this folder's project settings until you trust it.
      </Text>
      <NavRow
        id="folder-trust-review"
        icon="info"
        label={`Review ${folderName(prompt)}`}
        onPress={onReview}
      />
    </Card>
  );
}

/** The folder a start waits on, its trust and what trusting it allows. */
export function TrustReview({ prompt }: TrustProps) {
  const { folder_trust: trust, error } = prompt;

  return (
    <Box flexDirection="column" gap="lg">
      <FolderTrustDetails
        name={folderName(prompt)}
        repository={trust.repository}
        trust={trust}
      />
      {error && <Failure>{error}</Failure>}
    </Box>
  );
}

/** Cancel, then each choice, which starts the task with it. */
export const TrustStartActions = ({
  prompt,
  onChoose,
  onCancel,
}: TrustProps & {
  onChoose: (decision: FolderDecision) => unknown;
  onCancel: () => unknown;
}) => (
  <TrustActions
    trust={prompt.folder_trust}
    labels={{ trusted: "Trust and start", untrusted: "Start untrusted" }}
    onChoose={onChoose}
    onCancel={onCancel}
  />
);
