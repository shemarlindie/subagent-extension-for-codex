import type {
  ProjectDialog,
  RemoveProjectDialog,
} from "../../../../../panel/app/state/types.ts";
import { projectApproved } from "../../../../../panel/features/projects/selectors.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { Stacked } from "../../ui/stacked.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { view } from "../../ui/view.ts";
import {
  DeletionDetails,
  deletionReview,
} from "../dialogs/deletion-details.tsx";
import { dialogField } from "../dialogs/dialog-field.ts";

const BROWSING = "dialog:browsing";
const REMOVE_TASKS = "dialog:remove-tasks";
const REMOVE_SESSIONS = "dialog:remove-sessions";

/** Adds a folder that tasks may use, by path or from the service's picker. */
export function ProjectForm({ dialog }: { dialog: ProjectDialog }) {
  const { controller, local, state } = view();

  const [repository, setRepository] = dialogField(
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
        setRepository(picked.repository);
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
          value={repository}
          rows={2}
          autoFocus
          onInput={setRepository}
          onSubmit={add}
        />
      </Stacked>
      <FormFooter
        label="Add project"
        disabled={browsing || !repository.trim()}
        onSubmit={() => add(repository)}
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

/** Confirms removing a project, with a choice to remove its tasks too. */
export function RemoveProjectForm({ dialog }: { dialog: RemoveProjectDialog }) {
  const { controller, local, state } = view();
  const { project } = dialog;
  const { repository } = project;
  const deleteTasks = local.get(REMOVE_TASKS, false);
  const deleteAgentTasks = deleteTasks && local.get(REMOVE_SESSIONS, false);

  const review = deleteTasks
    ? deletionReview({ repository }, deleteAgentTasks)
    : undefined;

  const confirmation = review?.value?.confirmation;

  // Only another parent registration survives removal of this entry.
  const throughParent = projectApproved(
    state.projects.filter(
      (item) => item.kind === "parent" && item.repository !== repository,
    ),
    repository,
  );

  const remove = async () => {
    const removed = await controller.projects.manage(repository, undefined, {
      deleteTasks,
      deleteAgentTasks,
      confirmation,
    });

    if (!removed) review?.reload();
  };

  return (
    <Box flexDirection="column" gap="md">
      <Box flexDirection="column">
        <Text weight="semibold">{project.name ?? repository}</Text>
        <Text dimColor mono size="footnote" wrap="truncate-middle">
          {repository}
        </Text>
      </Box>
      {!deleteTasks && (
        <Text>
          Removes the saved registration. Your folder, task data and provider
          sessions stay.
        </Text>
      )}
      <Toggle
        id="remove-tasks"
        label="Also remove extension task data"
        help="Across all chats, including worktrees and uncommitted files. This can't be undone."
        checked={deleteTasks}
        disabled={state.busy}
        onChange={(checked) => {
          local.hold(REMOVE_SESSIONS, false);
          local.set(REMOVE_TASKS, checked);
        }}
      />
      {review && (
        <DeletionDetails
          review={review}
          onIncludeSession={(include) => local.set(REMOVE_SESSIONS, include)}
        />
      )}
      <Help>
        {throughParent
          ? "This project may still be registered through an approved parent folder. "
          : ""}
        Starting a task may automatically register it again.
        {project.kind === "parent"
          ? " To prevent this parent approval from returning on restart, remove it from service configuration too."
          : ""}
      </Help>
      <FormFooter
        label={deleteTasks ? "Remove project and tasks" : "Remove project"}
        disabled={deleteTasks && !confirmation}
        onSubmit={remove}
      />
    </Box>
  );
}
