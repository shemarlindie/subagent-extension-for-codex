import type { Project } from "../../../../../panel/app/state/types.ts";
import {
  removalAccess,
  removalLabel,
  removalSelection,
  removeTasksOption,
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
import { Checkbox } from "../../ui/option.tsx";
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

/** Confirm the entire target, independent of filters in the preview. */
function ConfirmRemoval({
  dialog,
  count,
  changed,
  deleteAgentTasks,
  discardChanges,
  blocked,
  consent,
  remove,
}: {
  dialog: RemovalDialog;
  count: number;
  changed: number;
  deleteAgentTasks: boolean;
  discardChanges: boolean;
  blocked: boolean;
  consent: (checked: boolean) => void;
  remove: () => Promise<void>;
}) {
  const { state } = view();
  const worktrees = removalCount(changed, "worktree");

  const target =
    dialog.kind === "remove-project"
      ? dialog.project.repository
      : `${dialog.repositories.length} missing folders`;

  return (
    <Box flexDirection="column" gap="md">
      <Text weight="semibold">{target}</Text>
      <Text>{`Remove all ${removalCount(count, "task")} and their recorded changes. ${changed ? `${worktrees} with uncommitted edits.` : ""}${deleteAgentTasks ? " Also delete the selected provider sessions." : ""}`}</Text>
      {changed > 0 && (
        <Checkbox
          id="discard-changes"
          label={`Discard edits in ${worktrees}`}
          checked={discardChanges}
          disabled={state.busy}
          onChange={(checked) => consent(checked)}
        />
      )}
      <FormFooter
        label={removalLabel(
          dialog.kind === "remove-project" ? 1 : dialog.repositories.length,
          count,
        )}
        disabled={blocked}
        onSubmit={remove}
      />
    </Box>
  );
}

const REVIEW = "dialog:removal-review";

/** A refreshed preview invalidates both the review and consent to discard edits. */
function removalState(review: ReturnType<typeof deletionReview> | undefined) {
  const { local, state } = view();
  const preview = review?.value;
  const confirmation = review?.confirmation;
  const tasks = preview?.tasks ?? [];
  const count = tasks.length;
  const changed = tasks.filter((task) => task.changedFiles).length;
  const discardChanges = Boolean(preview) && local.get(DISCARD) === preview;

  const confirming = preview !== undefined && local.get(REVIEW) === preview;

  const blocked =
    !state.connected ||
    (review !== undefined &&
      (!confirmation || !confirming || (changed > 0 && !discardChanges)));

  return {
    preview,
    confirmation,
    count,
    changed,
    discardChanges,
    confirming,
    blocked,
  };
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

  const {
    preview,
    confirmation,
    count,
    changed,
    discardChanges,
    confirming,
    blocked,
  } = removalState(review);

  const remove = async () => {
    if (
      blocked ||
      dialog !== controller.getSnapshot().dialog ||
      dialog.scope !== controller.getSnapshot().scopeVersion
    ) {
      return;
    }

    const removed = await submitRemoval(controller, dialog, {
      deleteTasks,
      deleteAgentTasks,
      discardChanges,
      confirmation,
    });

    if (!removed) review?.reload();
  };

  if (confirming) {
    return (
      <ConfirmRemoval
        dialog={dialog}
        count={count}
        changed={changed}
        deleteAgentTasks={deleteAgentTasks}
        discardChanges={discardChanges}
        blocked={blocked}
        consent={(checked) => local.set(DISCARD, checked ? preview : undefined)}
        remove={remove}
      />
    );
  }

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
      <Checkbox
        id="remove-tasks"
        {...removeTasksOption(selection)}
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
      <FormFooter
        label={
          deleteTasks
            ? "Review removal"
            : removalLabel(selection.missing?.length ?? 1, 0)
        }
        disabled={deleteTasks ? !confirmation : blocked}
        onSubmit={deleteTasks ? () => local.navigate(REVIEW, preview) : remove}
      />
    </Box>
  );
}
