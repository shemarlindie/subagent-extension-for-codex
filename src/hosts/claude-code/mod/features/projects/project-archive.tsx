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
import { SearchField } from "../../ui/field.tsx";
import { Checkbox } from "../../ui/option.tsx";
import { view } from "../../ui/view.ts";
import {
  DeletionDetails,
  deletionReview,
} from "../dialogs/deletion-details.tsx";
import { matchesWords } from "./word-search.ts";

/** View state that lasts while one project's archive is open. */
const STATE = "page:project-archive:";
const CHECKED = `${STATE}checked`;
/** The search outlasts reloads after an action. */
const QUERY = "page:project-archive-query";
const CONFIRMING = `${STATE}confirming`;
const SESSIONS = `${CONFIRMING}:sessions`;

type DeleteConfirmProps = { ids: string[]; onDone: () => Promise<unknown> };

/** Confirms deleting archived tasks, with a choice to delete their sessions too. */
function DeleteConfirm({ ids, onDone }: DeleteConfirmProps) {
  const { controller, local, state } = view();
  const includeSession = local.get(SESSIONS, false);
  const review = deletionReview(ids, includeSession, CONFIRMING);
  const single = ids.length === 1;

  const remove = async () => {
    await deleteTasks(controller, ids, review);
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
          onPress={() => local.clear(CONFIRMING)}
        />
        <Action
          id="archive-delete-confirm"
          label={single ? "Delete task" : `Delete ${ids.length} tasks`}
          primary
          disabled={state.busy || !review.confirmation}
          onPress={remove}
        />
      </Actions>
    </Card>
  );
}

type ProjectArchiveProps = {
  /** The project, or nothing for tasks outside saved projects. */
  repository?: string | undefined;
  name?: string | undefined;
  backLabel: string;
  onBack: () => unknown;
};

/**
 * A project's archived tasks from every chat, newest archive first. The user
 * unarchives or deletes the selected tasks, or all the tasks a search shows
 * when none are selected.
 */
export function ProjectArchive({
  repository,
  name,
  backLabel,
  onBack,
}: ProjectArchiveProps) {
  const { controller, local, state } = view();

  const read = local.load(STATE + repository, () =>
    readArchivedTasks(controller, repository),
  );

  const all = read.value ?? [];
  const query = local.get(QUERY, "");
  const searching = Boolean(query.trim());

  const tasks = all.filter((task) =>
    matchesWords(query, [task.title, checkoutLabel(task)]),
  );

  const checked = new Set(local.get<string[]>(CHECKED, []));
  const selected = tasks.filter((task) => checked.has(task.id));
  const targets = selected.length ? selected : tasks;
  const confirming = local.get<string[]>(CONFIRMING);
  const disabled = state.busy || !state.connected;
  let scope = searching ? "shown" : "all";
  if (selected.length) scope = "selected";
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

  if (confirming) {
    return (
      <Page
        title="Delete archived tasks?"
        backLabel="Archived tasks"
        backDisabled={state.busy}
        onBack={() => local.clear(CONFIRMING)}
      >
        <DeleteConfirm
          ids={confirming}
          onDone={() => {
            reload();

            return controller.refresh();
          }}
        />
      </Page>
    );
  }

  return (
    <Page
      title="Archived tasks"
      actions={
        <Action
          id="archive-refresh"
          quiet
          label="Refresh"
          disabled={disabled || read.loading}
          onPress={reload}
        />
      }
      subtitle={name ?? "Outside saved projects"}
      backLabel={backLabel}
      backDisabled={state.busy}
      onBack={() => {
        local.forget(STATE);
        local.forget(QUERY);

        return onBack();
      }}
    >
      {read.loading && <Loading />}
      {read.error && <Failure>{read.error}</Failure>}
      {read.value && !all.length && <Empty>No archived tasks here.</Empty>}
      {all.length > 0 && (
        <SearchField
          id="archive-search"
          placeholder="Find an archived task"
          value={query}
          onInput={(text) => local.set(QUERY, text)}
        />
      )}
      {all.length > 0 && !tasks.length && (
        <Empty>No archived tasks match “{query.trim()}”.</Empty>
      )}
      {tasks.length > 0 && (
        <Box gap="xs" flexWrap="wrap" alignItems="center">
          <Box flexGrow={1}>
            <Checkbox
              id="archive-select-all"
              label={
                selected.length
                  ? `${selected.length} of ${tasks.length} selected`
                  : `${tasks.length} ${searching ? "shown" : "archived"}`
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
            onPress={() =>
              local.navigate(
                CONFIRMING,
                targets.map(({ id }) => id),
              )
            }
          />
          <Action
            id="archive-unarchive"
            label={`Unarchive ${scope}`}
            disabled={disabled}
            onPress={unarchive}
          />
        </Box>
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
