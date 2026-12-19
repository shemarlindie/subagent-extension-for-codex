import {
  deletionTotals,
  deletionWarnings,
  readDeletionPreview,
  removalCount,
  sessionDeletionOption,
} from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { IconAction } from "../../ui/action.tsx";
import { Bullet } from "../../ui/bullet.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Checkbox } from "../../ui/option.tsx";
import { view } from "../../ui/view.ts";
import { PendingWork } from "./pending-work.tsx";
import { hasResources, Path, Target } from "./removal-target.tsx";

/** Reads exactly what deleting the task removes, for the choice shown. */
export function deletionReview(taskId: string, includeSession: boolean) {
  const { controller, local } = view();
  const reads = "dialog:deletion:";

  const read = local.load(`${reads}${taskId}:${includeSession}`, () =>
    readDeletionPreview(controller, [taskId], includeSession),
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
  onIncludeSession: (include: boolean) => void;
};

/** The session choice for one task and the exact list it changes. */
export function DeletionDetails({
  review,
  onIncludeSession,
}: DeletionDetailsProps) {
  const { state } = view();
  const { value: preview, loading, error, includeSession, reload } = review;
  const task = preview?.tasks[0];
  const totals = deletionTotals(preview);

  const { work, lead, treeWarning } = deletionWarnings(preview, state.tasks);

  return (
    <Box flexDirection="column" gap="md">
      <Checkbox
        id="delete-session"
        {...sessionDeletionOption(preview, true, includeSession, state.busy)}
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
        {task && <Help>Includes task history and recorded changes.</Help>}
        {task && hasResources(task) && <Target task={task} />}
      </Card>
    </Box>
  );
}
