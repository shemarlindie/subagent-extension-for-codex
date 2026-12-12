import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import {
  RemovalReview,
  REVIEW_PAGE_SIZE,
} from "../tasks/controls/removal-review.tsx";
import { ProjectRemovalForm } from "./project-removal-form.tsx";

export const removeMissingDialog = defineDialog<"remove-missing">({
  title: ({ repositories }) =>
    repositories.length === 1
      ? "Remove missing project?"
      : "Remove missing projects?",
  render: (dialog) => (
    <ProjectRemovalForm dialog={dialog}>
      <p>Only folders that are still missing lose approval.</p>
      {dialog.repositories.length > REVIEW_PAGE_SIZE ? (
        <RemovalReview
          items={dialog.repositories}
          title="Missing folders"
          label={`Review ${dialog.repositories.length.toLocaleString()} folders`}
        />
      ) : (
        <ul>
          {dialog.repositories.map((path) => (
            <li key={path}>
              <code className="managed-project-path">{path}</code>
            </li>
          ))}
        </ul>
      )}
    </ProjectRemovalForm>
  ),
  restoreFocus: () => document.getElementById("project-add"),
});
