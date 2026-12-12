import type { PathSymlink } from "../../../../../core/shared/filesystem/path-contract.ts";
import type {
  TaskDeletionTarget,
  TaskSessionDeletionTarget,
} from "../../../../../core/shared/tasks/deletion-contract.ts";
import { sessionAlreadyRemoved } from "../../../../../panel/features/tasks/controls/session-already-removed.ts";
import { changedFilesLabel } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Bullet } from "../../ui/bullet.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Warning } from "../../ui/feedback.tsx";

export function Path({ path, links }: { path: string; links?: PathSymlink[] }) {
  return (
    <Box flexDirection="column">
      <Text dimColor mono size="footnote">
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
export const hasResources = (task: TaskDeletionTarget) =>
  Boolean(
    task.worktree || task.branch || task.session || task.retainedWorktree,
  );

/** One task's resources: what goes, what is already gone and what stays. */
export function Target({
  task,
  open,
}: {
  task: TaskDeletionTarget;
  open: boolean;
}) {
  const { session, retainedWorktree: retained } = task;
  const gone = session && sessionAlreadyRemoved(session);

  return (
    <Disclosure
      id={`deletion-task:${task.id}`}
      title={task.title}
      detail={
        task.changedFiles
          ? changedFilesLabel(task.changedFiles, task.untrackedFiles)
          : undefined
      }
      initiallyOpen={open}
      content={() => (
        <Box flexDirection="column" gap="xs">
          <Help>
            {task.id}
            {gone ? " · provider session already removed" : ""}
          </Help>
          <Path path={task.repository} />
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
              <Text>Retained worktree</Text>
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
