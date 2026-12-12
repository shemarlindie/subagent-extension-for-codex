import type { Project } from "../../../../../panel/app/state/types.ts";
import {
  removalAccess,
  removalLabel,
  removalSelection,
  submitRemoval,
  type RemovalDialog,
} from "../../../../../panel/features/projects/project-removal.ts";
import {
  projectDisplayName,
  worktreeCount,
} from "../../../../../panel/features/projects/selectors.ts";
import { removalCount } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { Notice } from "../../ui/notice.tsx";
import { Checkbox } from "../../ui/option.tsx";
import { Switch } from "../../ui/switch.tsx";
import { view } from "../../ui/view.ts";
import {
  DeletionDetails,
  deletionReview,
} from "../dialogs/deletion-details.tsx";
import { RemovalList } from "../dialogs/removal-list.tsx";
import { Path } from "../dialogs/removal-target.tsx";

const DISCARD = "dialog:discard";
const REMOVE_TASKS = "dialog:remove-tasks";
const REMOVE_SESSIONS = "dialog:remove-sessions";

function Approval({ project }: { project: Project }) {
  const { links, main, source, auto } = removalAccess(project, view().state);

  return (
    <Box flexDirection="column">
      <Text weight="semibold">{projectDisplayName(project)}</Text>
      <Path path={project.repository} />
      {!!links.length && (
        <Help>
          {worktreeCount(links.length)} will lose inherited access. Their files,
          branches and tasks stay.
        </Help>
      )}
      {source && !project.missing && (
        <Help>
          Access remains through the{" "}
          {main ? "main checkout" : "approved parent folder"} at{" "}
          {source.repository}.
        </Help>
      )}
      {auto && (
        <Help>Starting a task from chat can add this project back.</Help>
      )}
      {project.kind === "parent" && (
        <Help>
          Remove this parent folder from service configuration to keep it from
          returning on restart.
        </Help>
      )}
    </Box>
  );
}

/** Removing saved approvals never opts the user into deleting tasks or edits. */
export function RemoveProjectForm({ dialog }: { dialog: RemovalDialog }) {
  const { controller, local, state } = view();
  const selection = removalSelection(dialog);
  const deleteTasks = local.get(REMOVE_TASKS, false);
  const deleteAgentTasks = deleteTasks && local.get(REMOVE_SESSIONS, false);

  const review = deleteTasks
    ? deletionReview(selection, deleteAgentTasks)
    : undefined;

  const preview = review?.value;
  const confirmation = preview?.confirmation;
  const tasks = preview?.tasks ?? [];
  const changed = tasks.filter((task) => task.changedFiles).length;

  const worktrees = removalCount(changed, "worktree");

  const discardChanges =
    !!preview &&
    local.get<typeof preview | undefined>(DISCARD, undefined) === preview;

  const blocked =
    deleteTasks && (!confirmation || (changed > 0 && !discardChanges));

  const remove = async () => {
    if (blocked || dialog.scope !== state.scopeVersion) return;

    const removed = await submitRemoval(controller, dialog, {
      deleteTasks,
      deleteAgentTasks,
      discardChanges,
      confirmation,
    });

    if (!removed) review?.reload();
  };

  const sessions = (include: boolean) => {
    local.hold(DISCARD, undefined);
    local.set(REMOVE_SESSIONS, include);
  };

  return (
    <Box flexDirection="column" gap="md">
      {dialog.kind === "remove-project" ? (
        <Approval project={dialog.project} />
      ) : (
        <RemovalList folders={dialog.repositories} />
      )}
      <Text>
        {selection.missing
          ? "Only folders that are still missing lose approval."
          : "By default, only the saved approval is removed."}
      </Text>
      <Switch
        id="remove-tasks"
        label="Also remove extension task data"
        help={
          selection.missing
            ? "Across all chats. Worktrees and branches stay. This can't be undone."
            : "Across all chats for this folder, including worktrees and local branches. This can't be undone."
        }
        checked={deleteTasks}
        disabled={state.busy}
        onChange={(value) => {
          local.hold(REMOVE_TASKS, value);
          sessions(false);
        }}
      />
      {review && (
        <DeletionDetails
          review={review}
          reviewingProject
          onIncludeSession={sessions}
        />
      )}
      {changed > 0 && (
        <Notice
          tone="warning"
          heading="Uncommitted changes"
          message={`Removing task data will discard edits in ${worktrees}.`}
        >
          <Checkbox
            id="discard-changes"
            label={
              changed === 1
                ? "Discard these changes"
                : `Discard changes in all ${worktrees}`
            }
            checked={discardChanges}
            disabled={state.busy || !confirmation}
            onChange={(checked) =>
              local.set(DISCARD, checked ? preview : undefined)
            }
          />
        </Notice>
      )}
      <FormFooter
        label={removalLabel(selection.missing?.length ?? 1, tasks.length)}
        disabled={blocked}
        onSubmit={remove}
      />
    </Box>
  );
}
