import type { TaskList } from "../../../../../panel/app/state/types.ts";
import { checkoutLabel } from "../../../../../panel/features/projects/selectors.ts";
import { formatArchivedAt } from "../../../../../panel/features/tasks/archive/archived-at.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { sectionGap, view } from "../../ui/view.ts";
import { scopeSubtitle } from "./list-controls.tsx";
import { leaveListPage } from "./list-view.ts";
import { matchesWords } from "./word-search.ts";

/** View state that lasts while the page is open. */
const STATE = "page:archived:";
const QUERY = `${STATE}query`;
const SEARCHING = `${STATE}searching`;
const SHOWN = `${STATE}shown`;
const PAGE_SIZE = 20;

/** The list scope's archived tasks, newest archive first. */
async function readArchived() {
  const { controller } = view();
  const { conversation, project, repository } = controller.getSnapshot();

  const { tasks } = await controller.tool<TaskList>("app_list_tasks", {
    conversation_id: conversation ?? null,
    ...(repository ? { project: project ?? repository } : {}),
    archived: "only",
    read_completed: "all",
  });

  return tasks.sort((a, b) =>
    (b.archived_at ?? "").localeCompare(a.archived_at ?? ""),
  );
}

/** One archived task: when it was archived, with Unarchive. */
function ArchivedRow({ task, reload }: { task: Task; reload: () => void }) {
  const { controller, state } = view();

  return (
    <Box columnGap={1} alignItems="center" paddingX="xs" paddingY="sm">
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Text weight="medium" wrap="truncate-end">
          {task.title}
        </Text>
        {task.archived_at && (
          <Text dimColor size="footnote" wrap="truncate-end">
            {`Archived ${formatArchivedAt(task.archived_at, state.host)}`}
          </Text>
        )}
      </Box>
      <Action
        id={`unarchive-${task.id}`}
        label="Unarchive"
        disabled={state.busy || !state.connected}
        onPress={async () => {
          const { failure } = await controller.taskActions.archive.setArchived(
            [task],
            false,
          );

          reload();
          if (failure) throw failure.error;
        }}
      />
    </Box>
  );
}

/** The archived tasks in the list's scope, which the user can restore. */
export function ArchivedPage() {
  const { local, state } = view();
  const key = `${STATE}read:${state.scopeVersion}`;
  const read = local.load(key, readArchived);
  const all = read.value ?? [];
  const query = local.get(QUERY, "");
  const searching = local.get(SEARCHING, false);
  const reload = () => local.clear(`${STATE}read:`);

  const tasks = all.filter((task) =>
    matchesWords(query, [task.title, checkoutLabel(task)]),
  );

  const shown = local.get(SHOWN, PAGE_SIZE);

  return (
    <Page
      title="Archived tasks"
      subtitle={scopeSubtitle()}
      backLabel="Manage"
      onBack={() => {
        local.forget(STATE);

        return leaveListPage();
      }}
      actions={
        all.length > 0 && (
          <IconAction
            id="archived-search"
            icon="search"
            label="Search archived tasks"
            onPress={() => {
              if (searching) local.forget(QUERY);
              local.set(SEARCHING, !searching);
            }}
          />
        )
      }
    >
      <Box flexDirection="column" gap={sectionGap()}>
        {searching && (
          <SearchField
            id="archived-query"
            placeholder="Find an archived task"
            value={query}
            autoFocus
            onInput={(text) => local.set(QUERY, text)}
          />
        )}
        {read.loading && <Loading />}
        {read.error && <Failure>{read.error}</Failure>}
        {read.value && !all.length && <Empty>No archived tasks.</Empty>}
        {all.length > 0 && !tasks.length && (
          <Empty>No archived tasks match “{query}”.</Empty>
        )}
        <Box flexDirection="column">
          {tasks.slice(0, shown).map((task) => (
            <ArchivedRow task={task} reload={reload} />
          ))}
        </Box>
        {tasks.length > shown && (
          <Box alignItems="center" justifyContent="space-between">
            <Help>{`${shown} of ${tasks.length}`}</Help>
            <Action
              id="archived-more"
              label="Show more"
              quiet
              onPress={() => local.set(SHOWN, shown + PAGE_SIZE)}
            />
          </Box>
        )}
      </Box>
    </Page>
  );
}
