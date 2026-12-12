import type { SubmitEvent } from "react";

import { useController } from "../../app/state/controller-context.tsx";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../shared/forms/form-footer.tsx";

/** Review a fixed set of unavailable folders before revoking their approvals. */
function RemoveMissingForm({ repositories }: { repositories: string[] }) {
  const controller = useController();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    controller.run(() =>
      controller.submit(async () => {
        await controller.tool("app_remove_missing_projects", { repositories });
      }),
    );
  }

  return (
    <form onSubmit={submit}>
      <p>
        This removes saved approvals only for folders that are still missing.
      </p>
      <ul>
        {repositories.map((path) => (
          <li key={path}>
            <code className="managed-project-path">{path}</code>
          </li>
        ))}
      </ul>
      <p className="form-note">
        Task history and parent approvals stay intact.
      </p>
      <FormFooter variant="danger" label="Remove missing" />
    </form>
  );
}

export const removeMissingDialog = defineDialog<"remove-missing">({
  title: ({ repositories }) =>
    repositories.length === 1
      ? "Remove missing project?"
      : "Remove missing projects?",
  render: ({ repositories }) => (
    <RemoveMissingForm repositories={repositories} />
  ),
  restoreFocus: () => document.getElementById("project-add"),
});
