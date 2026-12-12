import type { Task } from "../../../../../panel/app/state/types.ts";
import { checkoutLabel } from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import { readArchivedTasks } from "../../../../../panel/features/tasks/archive/project-archive.ts";
import { deleteTasks } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Failure, Loading } from "../../ui/feedback.tsx";
import { Checkbox } from "../../ui/option.tsx";
import { view } from "../../ui/view.ts";
import {
  DeletionDetails,
  deletionReview,
} from "../dialogs/deletion-details.tsx";

/** View state that lasts while one project's archive is open. */
const STATE = "project-archive:";
const CHECKED = `${STATE}checked`;
const CONFIRMING = `${STATE}confirming`;
const SESSIONS = `${STATE}sessions`;

type DeleteConfirmProps = { ids: string[]; onDone: () => Promise<unknown> };

/** Confirms deleting archived tasks, with a choice to delete their sessions too. */
function DeleteConfirm({ ids, onDone }: DeleteConfirmProps) {
  const { controller, local, state } = view();
  const includeSession = local.get(SESSIONS, false);
  const review = deletionReview(ids, includeSession);
  const confirmation = review.value?.confirmation;
  const single = ids.length === 1;

  const remove = async () => {
    if (!confirmation) return;

    try {
      await deleteTasks(controller, ids, includeSession, confirmation);
    } catch (error) {
      review.reload();
      throw error;
    }

    await onDone();
  };

  return (
    <Card tone="warning">
      <Text weight="semibold">
        Delete {single ? "this task" : `these ${ids.length} tasks`} and the
        resources listed below? This can't be undone.
      </Text>
      <DeletionDetails
        review={review}
        single={single}
        onIncludeSession={(include) => local.set(SESSIONS, include)}
      />
      <Actions>
        <Action
          id="archive-delete-cancel"
          label="Cancel"
          quiet
          onPress={() => local.set(CONFIRMING, false)}
        />
        <Action
          id="archive-delete-confirm"
          label={single ? "Delete task" : `Delete ${ids.length} tasks`}
          primary
          disabled={state.busy || !confirmation}
          onPress={remove}
        />
      </Actions>
    </Card>
  );
}

type ProjectArchiveProps = {
  repository?: string;
  name: string;
  onBack: () => void;
};

/**
 * A project's archived tasks from every chat, newest archive first. The user
 * unarchives or deletes the selected tasks, or all of them when none are
 * selected.
 */
export function ProjectArchive({
  repository,
  name,
  onBack,
}: ProjectArchiveProps) {
  const { controller, local, state } = view();

  // Undo can change the archive from outside this page, so it reads again.
  const read = local.load(`${STATE}${state.undoRevision}`, () =>
    readArchivedTasks(controller, repository),
  );

  const tasks = read.value ?? [];
  const checked = new Set(local.get<string[]>(CHECKED, []));
  const selected = tasks.filter((task) => checked.has(task.id));
  const targets = selected.length ? selected : tasks;
  const confirming = local.get(CONFIRMING, false);
  const disabled = state.busy || !state.connected || confirming;
  const scope = selected.length ? "selected" : "all";
  const reload = () => local.clear(STATE);

  const check = (task: Task, value: boolean) => {
    if (value) checked.add(task.id);
    else checked.delete(task.id);
    local.set(CHECKED, [...checked]);
  };

  const unarchive = async () => {
    const { failure } = await controller.taskActions.archive.setArchived(
      targets,
      false,
    );

    reload();
    if (failure) throw failure.error;
  };

  return (
    <Page
      title={repository ? `${name} archive` : name}
      subtitle={
        repository
          ? "Tasks archived from any chat in this project"
          : "Tasks outside saved projects"
      }
      backLabel="Projects"
      backDisabled={state.busy}
      onBack={() => {
        reload();
        onBack();
      }}
    >
      {read.loading && <Loading />}
      {read.error && <Failure>{read.error}</Failure>}
      {read.value && !tasks.length && <Empty>No archived tasks here.</Empty>}
      {tasks.length > 0 && (
        <Box columnGap="xs" rowGap="xs" flexWrap="wrap" alignItems="center">
          <Box flexGrow={1}>
            <Checkbox
              id="archive-select-all"
              label={
                selected.length
                  ? `${selected.length} of ${tasks.length} selected`
                  : `${tasks.length} archived`
              }
              checked={selected.length === tasks.length}
              disabled={disabled}
              onChange={(value) =>
                local.set(CHECKED, value ? tasks.map(({ id }) => id) : [])
              }
            />
          </Box>
          <Action
            id="archive-delete"
            label={`Delete ${scope}`}
            disabled={disabled}
            onPress={() => local.set(CONFIRMING, true)}
          />
          <Action
            id="archive-unarchive"
            label={`Unarchive ${scope}`}
            disabled={disabled}
            onPress={unarchive}
          />
        </Box>
      )}
      {confirming && (
        <DeleteConfirm
          ids={targets.map(({ id }) => id)}
          onDone={() => {
            reload();

            return controller.refresh();
          }}
        />
      )}
      <Box flexDirection="column" gap={0.4}>
        {tasks.map((task) => (
          <Checkbox
            id={`archived-${task.id}`}
            label={[task.title, checkoutLabel(task)]
              .filter(Boolean)
              .join(" · ")}
            help={
              task.archived_at
                ? `Archived ${formatArchivedAt(task.archived_at, state.host)}`
                : undefined
            }
            checked={checked.has(task.id)}
            disabled={disabled}
            onChange={(value) => check(task, value)}
          />
        ))}
      </Box>
    </Page>
  );
}
