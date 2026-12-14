import type { SelectionAction } from "../../../../../panel/features/tasks/list/selection-actions.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box } from "../../ui/elements.ts";
import { Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { scopeSubtitle } from "./list-controls.tsx";
import { listSelection, type ListSelection } from "./list-selection.ts";
import { TaskListBody, taskListRows } from "./task-list.tsx";

/** What the selection says under the title, such as "2 selected · 1 hidden". */
function selectionStatus(selection: ListSelection) {
  if (selection.working) return "Applying…";
  if (!selection.ids.size) return scopeSubtitle();

  return [
    `${selection.ids.size} selected`,
    selection.hidden ? `${selection.hidden} hidden` : "",
    selection.notice ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the selected tasks allow. Counts show when an action skips some. */
function SelectionActions({ selection }: { selection: ListSelection }) {
  const { blocked, apply, ids } = selection;
  const unpins = !selection.pinCount && selection.unpinCount > 0;

  const action = (id: SelectionAction, label: string, count: number) => (
    <Action
      id={`selected-${id}`}
      label={count && count < ids.size ? `${label} (${count})` : label}
      disabled={blocked || !count}
      onPress={() => apply(id)}
    />
  );

  return (
    <Actions>
      <Box alignItems="center" columnGap="xs">
        {action("read", "Mark read", selection.readCount)}
        {action("unread", "Mark unread", selection.unreadCount)}
      </Box>
      <Box alignItems="center" columnGap="xs">
        {unpins
          ? action("unpin", "Unpin", selection.unpinCount)
          : action("pin", "Pin", selection.pinCount)}
        {action("archive", "Archive", selection.archiveCount)}
        <Action
          id="selected-done"
          label="Done"
          primary
          onPress={selection.done}
        />
      </Box>
    </Actions>
  );
}

/** Picks tasks from the current list to archive, pin or mark at once. */
export function SelectPage() {
  const { state } = view();
  const rows = state.taskListLoading ? undefined : taskListRows();
  const selection = listSelection(rows?.tasks ?? [], rows?.shown ?? []);

  return (
    <Page
      title="Select tasks"
      subtitle={selectionStatus(selection)}
      backLabel="Tasks"
      onBack={selection.done}
      actions={
        <Action
          id="selected-shown"
          label={selection.allShown ? "Deselect all" : "Select all"}
          quiet
          disabled={selection.blocked || !rows?.shown.length}
          onPress={selection.toggleShown}
        />
      }
      footer={<SelectionActions selection={selection} />}
    >
      {rows ? (
        <TaskListBody rows={rows} selection={selection} />
      ) : (
        <Loading label="Loading tasks…" />
      )}
    </Page>
  );
}
