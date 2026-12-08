import { Menu } from "@base-ui/react/menu";

import { parentHost } from "../../../app/parent-host.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { buttonClass } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../shared/components/menu-popup.tsx";
import { TooltipWrapper } from "../../../shared/components/tooltip.tsx";
import { canToggleArchive } from "../archive/archive-actions.ts";

type TaskMenuProps = { task: Task };

function handoffMenuLabel(canSend: boolean, canCopy: boolean) {
  if (canSend) return `Bring to ${parentHost.name}`;

  return canCopy
    ? `Copy for ${parentHost.name}`
    : `Prepare message for ${parentHost.name}`;
}

/** Task actions beside the open task's title and status. */
export function TaskMenu({ task }: TaskMenuProps) {
  const controller = useController();

  const { canSend, busy } = useSnapshot((state) => ({
    canSend: state.host.canSend,
    busy: state.busy,
  }));

  const handoffLabel = handoffMenuLabel(
    canSend,
    !controller.transport.embedded,
  );

  const toggleRead = () =>
    controller.run(() => controller.taskActions.unread.toggle(task));

  const toggleArchive = () =>
    controller.run(() => controller.taskActions.archive.toggle(task));

  return (
    <Menu.Root>
      <TooltipWrapper label="Task actions">
        <Menu.Trigger
          id="task-menu"
          className={buttonClass("ghost", {
            className: "toolbar-icon-button task-menu",
          })}
          aria-label="Task actions"
        >
          <Icon name="more-circle" size={14} />
        </Menu.Trigger>
      </TooltipWrapper>
      <MenuPopup>
        <Menu.Item
          data-action={task.unread ? "mark-read" : "mark-unread"}
          onClick={toggleRead}
        >
          {task.unread ? "Mark read" : "Mark unread"}
        </Menu.Item>
        <Menu.Item
          data-action={task.archived_at ? "unarchive" : "archive"}
          disabled={!canToggleArchive(task)}
          onClick={toggleArchive}
        >
          {task.archived_at ? "Unarchive" : "Archive"}
        </Menu.Item>
        <Menu.Item
          data-action="handoff"
          disabled={busy}
          onClick={() => controller.open({ kind: "handoff", task })}
        >
          {handoffLabel}
        </Menu.Item>
        <Menu.Item
          data-action="delete"
          disabled={busy}
          onClick={() => controller.open({ kind: "delete", task })}
        >
          Delete task
        </Menu.Item>
      </MenuPopup>
    </Menu.Root>
  );
}
