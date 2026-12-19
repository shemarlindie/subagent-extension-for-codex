import type { ProjectDialog } from "../../../../../panel/app/state/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Field, hasText } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { Stacked } from "../../ui/labeled.tsx";
import { view } from "../../ui/view.ts";
import { dialogField } from "../dialogs/dialog-field.ts";

const BROWSING = "dialog:browsing";

/** Adds a folder that tasks may use, by path or from the service's picker. */
export function ProjectForm({ dialog }: { dialog: ProjectDialog }) {
  const { controller, local, state } = view();

  const repository = dialogField(
    "project",
    "repository",
    dialog.repository ?? "",
  );

  const browsing = local.get(BROWSING, false);

  const add = async (value: string) => {
    if (!local.get(BROWSING, false) && value.trim()) {
      await controller.projects.register(value.trim());
    }
  };

  const browse = async () => {
    local.set(BROWSING, true);

    try {
      const picked = await controller.projects.browse();

      // The form may have closed while the picker was open.
      if (picked.repository && controller.getSnapshot().dialog === dialog) {
        repository.save(picked.repository);
      }
    } finally {
      local.set(BROWSING, false);
    }
  };

  return (
    <Box flexDirection="column" gap="md">
      <Stacked
        label="Folder path"
        help="Delegated tasks can access this folder until you remove it. The path and the folder picker are on the computer running the service."
      >
        <Field
          id="project-repository"
          placeholder="/absolute/path/to/folder"
          value={repository.value}
          rows={2}
          autoFocus
          onInput={repository.save}
          redrawOn={hasText}
          onSubmit={add}
        />
      </Stacked>
      <FormFooter
        label="Add project"
        disabled={browsing || !hasText(repository.value)}
        onSubmit={() => add(repository.value)}
      >
        <Action
          id="project-browse"
          label={browsing ? "Choosing…" : "Browse…"}
          disabled={state.busy || browsing}
          onPress={browse}
        />
      </FormFooter>
    </Box>
  );
}
