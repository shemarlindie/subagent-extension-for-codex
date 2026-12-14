import { archivable } from "../../../../../core/shared/tasks/archive.ts";
import { isPinned } from "../../../../../panel/features/tasks/pins/pin-order.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { RenameField } from "../../ui/rename-field.tsx";
import { view } from "../../ui/view.ts";
import { Handoff } from "./handoff.tsx";
import { showDesk, showPage } from "./navigation.ts";

/** Task management, separate from the controls for the current turn. */
export function TaskActions({ task }: { task: Task }) {
  const { controller, local, state } = view();
  const { taskActions } = controller;
  const key = "preview:rename";
  const draft = local.get<string>(key);
  const pinned = isPinned(task);

  const archive = archivable(task) ? "Archive" : "Stop and archive";

  const rename = async (value: string) => {
    const title = value.trim();
    if (title && title !== task.title) await taskActions.rename(task, title);

    if (controller.getSnapshot().selected === task.id) {
      local.set(key, undefined);
    }
  };

  return (
    <Page
      title="Task actions"
      subtitle={task.title}
      backLabel="Task"
      onBack={showDesk}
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
      {draft === undefined ? (
        <NavRow
          id="task-rename"
          label="Rename"
          onPress={() => local.set(key, task.title)}
        />
      ) : (
        <RenameField
          id={key}
          placeholder="Task title"
          draft={draft}
          onSave={rename}
        />
      )}
      <NavRow
        id="task-pin"
        icon={pinned ? "unpin" : "pin"}
        label={pinned ? "Unpin" : "Pin"}
        onPress={() => taskActions.pins.setPinned([task], !pinned)}
      />
      <NavRow
        id="task-read"
        label={task.unread ? "Mark read" : "Mark unread"}
        onPress={() => taskActions.unread.toggle(task)}
      />
      <NavRow
        id="task-details"
        label="Details"
        icon="info"
        onPress={() => showPage("details")}
      />
      <Handoff task={task} />
      <NavRow
        id="task-archive"
        label={task.archived_at ? "Unarchive" : archive}
        onPress={() => taskActions.archive.toggle(task)}
      />
    </Page>
  );
}
