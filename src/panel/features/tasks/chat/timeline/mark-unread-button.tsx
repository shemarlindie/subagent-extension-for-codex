import { useController } from "../../../../app/state/controller-context.tsx";
import { findTask } from "../../../../app/state/selectors.ts";
import { IconButton } from "../../../../shared/components/button/icon-button.tsx";

type MarkUnreadButtonProps = {
  taskId: string;
  /** The message's event; it and the events after it become unread. */
  eventId: number;
};

/** Marks the task unread from one of its messages, so that message and the ones after it are new. */
export function MarkUnreadButton({ taskId, eventId }: MarkUnreadButtonProps) {
  const controller = useController();
  const label = "Mark unread from here";

  const markUnread = () => {
    const task = findTask(controller.getSnapshot(), taskId);

    if (task) {
      controller.run(() =>
        controller.taskActions.unread.markUnreadFrom(task, eventId),
      );
    }
  };

  return (
    <IconButton
      label={label}
      icon="eye-off"
      size={10}
      className="file-action file-copy-inline"
      onClick={markUnread}
    />
  );
}
