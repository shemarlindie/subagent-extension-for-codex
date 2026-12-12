import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { ProjectRemovalForm } from "./project-removal-form.tsx";

export const removeMissingDialog = defineDialog<"remove-missing">({
  title: () => null,
  render: (dialog) => (
    <ProjectRemovalForm
      dialog={dialog}
      title={
        dialog.repositories.length === 1
          ? "Remove missing project?"
          : "Remove missing projects?"
      }
    >
      <p>Only folders that are still missing lose approval.</p>
    </ProjectRemovalForm>
  ),
  restoreFocus: () => document.getElementById("project-add"),
});
