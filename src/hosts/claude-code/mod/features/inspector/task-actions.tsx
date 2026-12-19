import { archivable } from "../../../../../core/shared/tasks/archive.ts";
import { isPinned } from "../../../../../panel/features/tasks/pins/pin-order.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { EditField, type EditDraft } from "../../ui/edit-field.tsx";
import { Box } from "../../ui/elements.ts";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { Handoff } from "./handoff.tsx";
import { showPage, taskHeading, taskLinks } from "./navigation.ts";

/** Edit the title in place. Only the originating task can close the field. */
function RenameTask({ task }: { task: Task }) {
  const { controller, local } = view();
  const key = "preview:rename";
  const draft = local.get<EditDraft>(key);

  if (draft === undefined) {
    return (
      <NavRow
        id="task-rename"
        icon="rename"
        immediate
        label="Rename"
        onPress={() => local.set(key, { text: task.title })}
      />
    );
  }

  return (
    <Box flexDirection="column" paddingBottom="xs">
      <EditField
        id={key}
        draft={draft}
        original={task.title}
        placeholder="Task title"
        onSave={(title) => controller.taskActions.rename(task, title)}
      />
    </Box>
  );
}

/** Task management, separate from the controls for the current turn. */
export function TaskActions({ task }: { task: Task }) {
  const { controller, state } = view();
  const { taskActions } = controller;
  const pinned = isPinned(task);

  const immediate = Boolean(task.archived_at) || archivable(task);
  const archive = immediate ? "Archive" : "Stop and archive";

  return (
    <Page
      title="Task actions"
      {...taskHeading(task)}
      footer={
        <Actions>
          <Action
            id="task-delete"
            label="Delete task"
            disabled={state.busy}
            onPress={() => controller.open({ kind: "delete", task })}
          />
        </Actions>
      }
    >
      <Box flexDirection="column">
        <RenameTask task={task} />
        <NavRow
          id="task-pin"
          immediate
          icon={pinned ? "unpin" : "pin"}
          label={pinned ? "Unpin" : "Pin"}
          onPress={() => taskActions.pins.setPinned([task], !pinned)}
        />
        <NavRow
          id="task-read"
          icon={task.unread ? "preview" : "unread"}
          immediate
          label={task.unread ? "Mark read" : "Mark unread"}
          onPress={() => taskActions.unread.toggle(task)}
        />
        <NavRow id="task-details" {...taskLinks.details} />
        {state.planUsage && (
          <NavRow
            id="task-usage"
            label="Plan usage"
            onPress={() => showPage("usage")}
          />
        )}
        <Handoff task={task} />
        <NavRow
          id="task-archive"
          icon="archive"
          immediate={immediate}
          label={task.archived_at ? "Unarchive" : archive}
          onPress={() => taskActions.archive.toggle(task)}
        />
      </Box>
    </Page>
  );
}
