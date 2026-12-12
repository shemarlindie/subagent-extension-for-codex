import { pendingWork } from "../../../../../core/shared/tasks/pending-work.ts";
import { sessionAlreadyRemoved } from "../../../../../panel/features/tasks/controls/session-already-removed.ts";
import {
  deletionTotals,
  readDeletionPreview,
  removalCount,
  type DeletionSelection,
} from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { IconAction } from "../../ui/action.tsx";
import { Bullet } from "../../ui/bullet.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { view } from "../../ui/view.ts";
import { PendingWork } from "./pending-work.tsx";
import { RemovalList } from "./removal-list.tsx";
import { hasResources, Path, Target } from "./removal-target.tsx";

const READS = "deletion:";

/** Reads exactly what the open confirmation removes, for the choice shown. */
export function deletionReview(
  selection: DeletionSelection,
  includeSession: boolean,
) {
  const { controller, local } = view();

  const read = local.load(
    `${READS}${JSON.stringify(selection)}:${includeSession}`,
    () => readDeletionPreview(controller, selection, includeSession),
  );

  return { ...read, includeSession, reload: () => local.clear(READS) };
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

  // Listed tasks follow work that ends while the form is open.
  const work = tasks.map((target) => {
    const task = state.tasks.find(({ id }) => id === target.id);

    return task ? pendingWork(task) : target.pending;
  });

  const trees = tasks.some(
    ({ session }) => session?.tree && !sessionAlreadyRemoved(session),
  );

  return (
    <Box flexDirection="column" gap="md">
      <Toggle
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
        <PendingWork
          lead={
            tasks.length === 1
              ? "Deleting the task first does the following:"
              : "Deleting these tasks first does the following:"
          }
          work={work}
        />
        {trees && (
          <Text>
            {tasks.length === 1
              ? "Delete this task and all its child sessions, including any added before deletion finishes?"
              : "Delete the selected Codex tasks and all their child sessions, including any added before deletion finishes?"}
          </Text>
        )}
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
