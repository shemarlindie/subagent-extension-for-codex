import type { Task, TaskList } from "../../../../../panel/app/state/types.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import { deleteTasks } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Loading, Notice } from "../../ui/feedback.tsx";
import { Page } from "../../ui/page.tsx";
import { Toggle } from "../../ui/toggle.tsx";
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
    <Notice tone="warning">
      <Text>
        Delete {single ? "this task" : `these ${ids.length} tasks`} and the
        resources listed below? This can't be undone.
      </Text>
      <DeletionDetails
        review={review}
        single={single}
        onIncludeSession={(include) => local.set(SESSIONS, include)}
      />
      <Box columnGap={1}>
        <Action
          id="archive-delete-cancel"
          label="Cancel"
          onPress={() => local.set(CONFIRMING, false)}
        />
        <Action
          id="archive-delete-confirm"
          label={single ? "Delete task" : `Delete ${ids.length} tasks`}
          primary
          disabled={state.busy || !confirmation}
          onPress={remove}
        />
      </Box>
    </Notice>
  );
}

type ProjectArchiveProps = {
  repository: string;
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
  const read = local.load(`${STATE}${state.undoRevision}`, async () => {
    const { tasks } = await controller.tool<TaskList>("app_list_tasks", {
      conversation_id: null,
      repository,
      archived: "only",
      read_completed: "all",
    });

    return tasks.sort((a, b) =>
      (b.archived_at ?? "").localeCompare(a.archived_at ?? ""),
    );
  });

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
      title={`${name} archive`}
      backLabel="Projects"
      backDisabled={state.busy}
      onBack={() => {
        reload();
        onBack();
      }}
    >
      <Box flexDirection="column" gap={1}>
        {read.loading && <Loading />}
        {read.error && <Text color="error">{read.error}</Text>}
        {read.value && !tasks.length && (
          <Help>
            Tasks you archive in any chat in this project appear here.
          </Help>
        )}
        {tasks.length > 0 && (
          <Box flexDirection="column">
            <Help>Includes tasks archived from any chat in this project.</Help>
            <Box columnGap={2} flexWrap="wrap">
              <Toggle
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
              <Action
                id="archive-unarchive"
                label={`Unarchive ${scope}`}
                disabled={disabled}
                onPress={unarchive}
              />
              <Action
                id="archive-delete"
                label={`Delete ${scope}`}
                disabled={disabled}
                onPress={() => local.set(CONFIRMING, true)}
              />
            </Box>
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
        <Box flexDirection="column">
          {tasks.map((task) => (
            <Toggle
              id={`archived-${task.id}`}
              label={[
                task.title,
                ...(task.archived_at
                  ? [
                      `Archived ${formatArchivedAt(task.archived_at, state.host)}`,
                    ]
                  : []),
              ].join(" · ")}
              checked={checked.has(task.id)}
              disabled={disabled}
              onChange={(value) => check(task, value)}
            />
          ))}
        </Box>
      </Box>
    </Page>
  );
}
