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
  const add = () => controller.projects.register(repository.trim());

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
    <Box flexDirection="column" gap={1}>
      <Text dimColor>
        Adding a folder allows delegated tasks to access it until you remove it.
        Enter a path on the computer running the service. Browse opens a folder
        picker on that computer.
      </Text>
      <Field
        id="project-repository"
        label="Folder path"
        placeholder="/absolute/path/to/folder"
        value={repository}
        submitLabel="add"
        autoFocus
        onInput={setRepository}
        onSubmit={(value) => controller.projects.register(value.trim())}
      />
      <FormFooter
        label="Add project"
        disabled={browsing || !repository.trim()}
        onSubmit={add}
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
    <Box flexDirection="column" gap={1}>
      <Text bold>{project.name ?? repository}</Text>
      {!deleteTasks && (
        <Box flexDirection="column">
          <Text>{repository}</Text>
          <Help>
            Removes the saved registration. Your folder, task data and provider
            sessions stay.
          </Help>
        </Box>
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
