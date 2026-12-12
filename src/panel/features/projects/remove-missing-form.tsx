import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { ProjectRemovalForm } from "./project-removal-form.tsx";

export const removeMissingDialog = defineDialog<"remove-missing">({
  title: ({ repositories }) =>
    repositories.length === 1
      ? "Remove missing project?"
      : "Remove missing projects?",
  render: (dialog) => (
    <ProjectRemovalForm dialog={dialog} note="Parent approvals stay in place.">
      <p>Only folders that are still missing lose approval.</p>
      <ul>
        {dialog.repositories.map((path) => (
          <li key={path}>
            <code className="managed-project-path">{path}</code>
          </li>
        ))}
      </ul>
    </ProjectRemovalForm>
  ),
  restoreFocus: () => document.getElementById("project-add"),
});
