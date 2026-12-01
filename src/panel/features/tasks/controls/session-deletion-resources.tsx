import type { TaskSessionDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { TaskDeletionPath } from "./task-deletion-path.tsx";

type SessionDeletionResourcesProps = { session: TaskSessionDeletionTarget };

/** Lists the native identities or exact files covered by the removal. */
export function SessionDeletionResources({
  session,
}: SessionDeletionResourcesProps) {
  if (session.tree) {
    return (
      <>
        <li>
          Root session <code>{session.tree.root}</code>
        </li>
        {session.tree.children.map((id) => (
          <li key={id}>
            Child session <code>{id}</code>
          </li>
        ))}
      </>
    );
  }

  return session.resources.map((resource) => (
    <li key={resource.path}>
      {resource.kind === "directory"
        ? "Session folder and all contents"
        : "Session transcript"}
      : <TaskDeletionPath path={resource.path} symlinks={resource.symlinks} />
    </li>
  ));
}
