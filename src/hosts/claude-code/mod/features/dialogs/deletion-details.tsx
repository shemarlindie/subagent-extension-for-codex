import {
  deletionTotals,
  deletionWarnings,
  readDeletionPreview,
  removalCount,
  type DeletionSelection,
} from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { IconAction } from "../../ui/action.tsx";
import { Bullet } from "../../ui/bullet.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Switch } from "../../ui/switch.tsx";
import { view } from "../../ui/view.ts";
import { PendingWork } from "./pending-work.tsx";
import { RemovalList } from "./removal-list.tsx";
import { hasResources, Path, Target } from "./removal-target.tsx";

/** Reads exactly what the open confirmation removes, for the choice shown. */
export function deletionReview(
  selection: DeletionSelection,
  includeSession: boolean,
  scope = "dialog",
) {
  const { controller, local } = view();
  const reads = `${scope}:deletion:`;

  const read = local.load(
    `${reads}${JSON.stringify(selection)}:${includeSession}`,
    () => readDeletionPreview(controller, selection, includeSession),
  );

  return {
    ...read,
    confirmation: read.value?.confirmation,
    includeSession,
    reload: () => local.clear(reads),
  };
}

/** What the deletion keeps and what it removes. */
const Totals = ({ totals }: { totals: ReturnType<typeof deletionTotals> }) => (
  <Box flexDirection="column" gap="sm">
    {totals.removed.length > 0 && (
      <Box flexDirection="column">
        <Text weight="medium">Will be removed</Text>
        {totals.removed.map(([count, label]) => (
          <Bullet>
            <Text>{removalCount(count, label)}</Text>
          </Bullet>
        ))}
      </Box>
    )}
    {(totals.repositories.size > 0 || totals.retained.length > 0) && (
      <Box flexDirection="column">
        <Text weight="medium">Will remain</Text>
        {[...totals.repositories].map(([path, links]) => (
          <Bullet>
            <Text>Project files</Text>
            <Path path={path} {...(links ? { links } : {})} />
          </Bullet>
        ))}
        {totals.retained.map((label) => (
          <Bullet>
            <Text>{label}</Text>
          </Bullet>
        ))}
      </Box>
    )}
  </Box>
);

type DeletionDetailsProps = {
  review: ReturnType<typeof deletionReview>;
  single?: boolean;
  reviewingProject?: boolean;
  onIncludeSession: (include: boolean) => void;
};

/** The session choice and the exact list it changes. */
export function DeletionDetails({
  review,
  single,
  reviewingProject,
  onIncludeSession,
}: DeletionDetailsProps) {
  const { state } = view();
  const { value: preview, loading, error, includeSession, reload } = review;
  const session = preview?.sessionDeletion;
  const tasks = preview?.tasks ?? [];
  const totals = deletionTotals(preview);

  const { work, lead, treeWarning } = deletionWarnings(preview, state.tasks);

  return (
    <Box flexDirection="column" gap="md">
      <Switch
        id="delete-session"
        label={
          single ? "Also delete the agent task" : "Also delete the agent tasks"
        }
        help={
          session
            ? (session.message ?? "Includes any remaining provider sessions.")
            : "Checking session files…"
        }
        checked={includeSession}
        disabled={state.busy || (!session?.available && !includeSession)}
        onChange={onIncludeSession}
      />
      <Card>
        <Box columnGap="xs" alignItems="center" minHeight={1.4}>
          <Box flexGrow={1}>
            <Text weight="semibold">Removal details</Text>
          </Box>
          {loading ? (
            <Help>Checking…</Help>
          ) : (
            <IconAction
              id="deletion-refresh"
              icon="refresh"
              label="Refresh"
              disabled={state.busy}
              onPress={reload}
            />
          )}
        </Box>
        {error && <Failure>{error}</Failure>}
        <PendingWork lead={lead} work={work} />
        {treeWarning && <Text>{treeWarning}</Text>}
        <Totals totals={totals} />
        {tasks.length > 0 && (
          <Help>Includes task history and recorded changes.</Help>
        )}
        {reviewingProject ? (
          <RemovalList tasks={tasks} />
        ) : (
          tasks
            .filter(hasResources)
            .map((task) => <Target task={task} open={tasks.length === 1} />)
        )}
        {reviewingProject && preview && !tasks.length && (
          <Text>No task records or worktrees remain.</Text>
        )}
      </Card>
    </Box>
  );
}
