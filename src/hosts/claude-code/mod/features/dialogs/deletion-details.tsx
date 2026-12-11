import type { PathSymlink } from "../../../../../core/shared/filesystem/path-contract.ts";
import type {
  TaskDeletionTarget,
  TaskSessionDeletionTarget,
} from "../../../../../core/shared/tasks/deletion-contract.ts";
import { pendingWork } from "../../../../../core/shared/tasks/pending-work.ts";
import { sessionAlreadyRemoved } from "../../../../../panel/features/tasks/controls/session-already-removed.ts";
import {
  deletionTotals,
  readDeletionPreview,
  type DeletionSelection,
} from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { IconAction } from "../../ui/action.tsx";
import { Bullet } from "../../ui/bullet.tsx";
import { Card } from "../../ui/card.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help, Warning } from "../../ui/feedback.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { view } from "../../ui/view.ts";
import { PendingWork } from "./pending-work.tsx";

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

function Path({ path, links }: { path: string; links?: PathSymlink[] }) {
  return (
    <Box flexDirection="column">
      <Text dimColor mono size="footnote" wrap="truncate-middle">
        {path}
      </Text>
      {links?.map((link) => (
        <Help>{`Symbolic link ${link.path} resolves to ${link.target}`}</Help>
      ))}
    </Box>
  );
}

/** The provider's sessions or files a removal covers. */
function SessionResources({ session }: { session: TaskSessionDeletionTarget }) {
  const { tree, resources } = session;

  return (
    <Box flexDirection="column">
      {tree && (
        <Bullet>
          <Text>Root session {tree.root}</Text>
        </Bullet>
      )}
      {tree?.children.map((id) => (
        <Bullet>
          <Text>Child session {id}</Text>
        </Bullet>
      ))}
      {!tree &&
        resources.map(({ kind, path, symlinks }) => (
          <Bullet>
            <Text>
              {kind === "directory"
                ? "Session folder and all contents"
                : "Session transcript"}
            </Text>
            <Path path={path} {...(symlinks ? { links: symlinks } : {})} />
          </Bullet>
        ))}
    </Box>
  );
}

/** Whether a task has more to list than its own record. */
const hasResources = (task: TaskDeletionTarget) =>
  Boolean(
    task.worktree || task.branch || task.session || task.retainedWorktree,
  );

/** One task's resources: what goes, what is already gone and what stays. */
function Target({ task, open }: { task: TaskDeletionTarget; open: boolean }) {
  const { session, retainedWorktree: retained } = task;
  const gone = session && sessionAlreadyRemoved(session);

  return (
    <Disclosure
      id={`deletion-task:${task.id}`}
      title={task.title}
      detail={[
        task.id,
        ...(gone ? ["provider session already removed"] : []),
      ].join(" · ")}
      initiallyOpen={open}
      content={() => (
        <Box flexDirection="column" gap="xs">
          {task.worktreeWarning && <Warning>{task.worktreeWarning}</Warning>}
          {task.worktree && (
            <Bullet>
              <Text>
                Worktree folder and all contents, including uncommitted files
              </Text>
              <Path
                path={task.worktree}
                {...(task.worktreeSymlinks
                  ? { links: task.worktreeSymlinks }
                  : {})}
              />
            </Bullet>
          )}
          {task.branch && (
            <Bullet>
              <Text>Local Git branch {task.branch}</Text>
            </Bullet>
          )}
          {session && gone && session.tree && <Help>Already removed</Help>}
          {session && (!gone || session.tree) && (
            <SessionResources session={session} />
          )}
          {(retained?.worktree || retained?.branch) && <Help>Will remain</Help>}
          {retained?.worktree && (
            <Bullet>
              <Text>Worktree outside the managed folder</Text>
              <Path path={retained.worktree} />
            </Bullet>
          )}
          {retained?.branch && (
            <Bullet>
              <Text>Local Git branch {retained.branch}</Text>
            </Bullet>
          )}
        </Box>
      )}
    />
  );
}

/** What the deletion keeps and what it removes. */
const Totals = ({ totals }: { totals: ReturnType<typeof deletionTotals> }) => (
  <Box flexDirection="column" gap="sm">
    {totals.removed.length > 0 && (
      <Box flexDirection="column">
        <Text weight="medium">Will be removed</Text>
        {totals.removed.map((text) => (
          <Bullet>
            <Text>{text}</Text>
          </Bullet>
        ))}
      </Box>
    )}
    {(totals.repositories.size > 0 || totals.retainedSessions > 0) && (
      <Box flexDirection="column">
        <Text weight="medium">Will remain</Text>
        {[...totals.repositories].map(([path, links]) => (
          <Bullet>
            <Text>Project files</Text>
            <Path path={path} {...(links ? { links } : {})} />
          </Bullet>
        ))}
        {totals.retainedSessions > 0 && (
          <Bullet>
            <Text>Provider sessions ({totals.retainedSessions})</Text>
          </Bullet>
        )}
      </Box>
    )}
  </Box>
);

type DeletionDetailsProps = {
  review: ReturnType<typeof deletionReview>;
  single?: boolean;
  onIncludeSession: (include: boolean) => void;
};

/** The session choice and the exact list it changes. */
export function DeletionDetails({
  review,
  single,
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
        {tasks.length > 0 && (
          <Box flexDirection="column">
            {tasks.filter(hasResources).map((task) => (
              <Target task={task} open={tasks.length === 1} />
            ))}
          </Box>
        )}
        {preview?.project && !tasks.length && (
          <Text>No task records or worktrees remain.</Text>
        )}
      </Card>
    </Box>
  );
}
