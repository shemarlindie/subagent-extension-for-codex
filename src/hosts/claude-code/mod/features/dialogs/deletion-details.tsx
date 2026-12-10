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
import { Action } from "../../ui/action.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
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
      <Text>{path}</Text>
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
      {tree && <Text>• Root session {tree.root}</Text>}
      {tree?.children.map((id) => (
        <Text>• Child session {id}</Text>
      ))}
      {!tree &&
        resources.map(({ kind, path, symlinks }) => (
          <Box columnGap={1}>
            <Text>
              {kind === "directory"
                ? "• Session folder and all contents:"
                : "• Session transcript:"}
            </Text>
            <Path path={path} {...(symlinks ? { links: symlinks } : {})} />
          </Box>
        ))}
    </Box>
  );
}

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
        <Box flexDirection="column">
          {task.worktreeWarning && (
            <Text color="warning">{task.worktreeWarning}</Text>
          )}
          {task.worktree && (
            <Box flexDirection="column">
              <Text>
                • Worktree folder and all contents, including uncommitted files:
              </Text>
              <Box paddingLeft={2}>
                <Path
                  path={task.worktree}
                  {...(task.worktreeSymlinks
                    ? { links: task.worktreeSymlinks }
                    : {})}
                />
              </Box>
            </Box>
          )}
          {task.branch && <Text>• Local Git branch: {task.branch}</Text>}
          {session && gone && session.tree && <Help>Already removed</Help>}
          {session && (!gone || session.tree) && (
            <SessionResources session={session} />
          )}
          {(retained?.worktree || retained?.branch) && <Help>Will remain</Help>}
          {retained?.worktree && (
            <Text>
              • Worktree outside the managed folder: {retained.worktree}
            </Text>
          )}
          {retained?.branch && (
            <Text>• Local Git branch: {retained.branch}</Text>
          )}
        </Box>
      )}
    />
  );
}

/** What the deletion keeps and what it removes. */
const Totals = ({ totals }: { totals: ReturnType<typeof deletionTotals> }) => (
  <Box flexDirection="column">
    {totals.repositories.size > 0 && <Text bold>Will remain</Text>}
    {[...totals.repositories].map(([path, links]) => (
      <Box columnGap={1}>
        <Text>• Project files:</Text>
        <Path path={path} {...(links ? { links } : {})} />
      </Box>
    ))}
    {totals.retainedSessions > 0 && (
      <Text>• Provider sessions ({totals.retainedSessions})</Text>
    )}
    {totals.removed.length > 0 && <Text bold>Will be removed</Text>}
    {totals.removed.map((text) => (
      <Text>• {text}</Text>
    ))}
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
    <Box flexDirection="column">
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
      <Box columnGap={2}>
        <Text bold>Removal details</Text>
        {loading ? (
          <Help>Checking…</Help>
        ) : (
          <Action
            id="deletion-refresh"
            label="Refresh"
            quiet
            disabled={state.busy}
            onPress={reload}
          />
        )}
      </Box>
      {error && <Text color="error">{error}</Text>}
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
      {tasks.map((task) => (
        <Target task={task} open={tasks.length === 1} />
      ))}
      {preview?.project && !tasks.length && (
        <Text>No task records or worktrees remain.</Text>
      )}
    </Box>
  );
}
