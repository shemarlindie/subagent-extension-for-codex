import { ContextMenu } from "@base-ui/react/context-menu";
import { memo, type MouseEvent, type SyntheticEvent } from "react";

import {
  pinnedPlan,
  planProgress,
} from "../../../../core/shared/tasks/plan.ts";
import { rowStatus } from "../../../../core/shared/tasks/task-status.ts";
import { labelFromKey } from "../../../../core/shared/text.ts";
import { useController } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { IconButton } from "../../../shared/components/button/icon-button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../shared/components/menu-popup.tsx";
import { reducedMotion } from "../../../shared/components/motion/motion-utils.ts";
import { Presence } from "../../../shared/components/motion/presence.tsx";
import { CheckoutLabel } from "../../projects/checkout-label.tsx";
import { checkoutLabel } from "../../projects/selectors.ts";
import { composerMode } from "../chat/chat-model.ts";
import { isPinned } from "../pins/pin-order.ts";
import { UnreadDot } from "../unread/unread-dot.tsx";
import { TaskStatusIcon } from "./task-status-icon.tsx";
import { statusTone } from "./task-status.ts";
import type { RowReorder } from "./use-pinned-reorder.ts";
import type { TaskRowClick } from "./use-task-selection.ts";
import { taskWorkerIconName } from "./worker-profile-icons.ts";

interface TaskRowProps {
  task: Task;
  current: boolean;
  pressed?: boolean;
  disabled?: boolean;
  /** The task's project, under its title, where the list mixes projects. */
  project?: string;
  /** Set when the row can move within the Pinned group. */
  reorder?: RowReorder;
  onActivate?: (id: string, action: TaskRowClick) => void;
  /** Runs an action that can remove the row, keeping focus in the list. */
  keepFocus?: (id: string, action: () => Promise<unknown>) => Promise<unknown>;
}

// Pixels per second a long title slides on hover or focus.
const TITLE_SLIDE_SPEED = 50;

/**
 * Times a long title's slide from its overflow, so every title slides at
 * about the same easy pace. CSS can't turn a width into a duration. Titles
 * measure when they mount, which covers rows that appear under a still
 * pointer, and again on hover or focus in case the row's width changed.
 */
function paceTitleSlide(title: HTMLElement | null) {
  const text = title?.querySelector<HTMLElement>(".row-title-text");
  if (!title || !text) return;

  const overflow = text.offsetWidth - title.clientWidth;

  // With reduced motion, CSS makes a long title jump to its end, which can
  // skip its middle, so a tooltip shows the whole title.
  const still = reducedMotion(title);
  title.title = still && overflow > 0 ? text.textContent : "";
  if (still || overflow <= 0) return;

  const seconds = Math.max(0.6, overflow / TITLE_SLIDE_SPEED);
  title.style.setProperty("--row-title-slide-duration", `${seconds}s`);

  // Measuring on hover applies the hover style first, which starts the slide
  // with the old duration, so the slide takes the new one directly.
  for (const animation of title.getAnimations({ subtree: true })) {
    if (animation instanceof CSSTransition) {
      animation.effect?.updateTiming({ duration: seconds * 1000 });
    }
  }
}

const repaceTitleSlide = (event: SyntheticEvent<HTMLElement>) =>
  paceTitleSlide(event.currentTarget.querySelector(".row-title"));

/** A task in the list with actions on right-click or long-press. */
export const TaskRow = memo(function TaskRow({
  task,
  current,
  pressed,
  disabled,
  project,
  reorder,
  onActivate,
  keepFocus,
}: TaskRowProps) {
  const controller = useController();

  const pinned = isPinned(task);

  const select = (event: MouseEvent<HTMLButtonElement>) => {
    if (!onActivate) {
      controller.run(() => controller.selection.select(task.id));

      return;
    }

    if (event.shiftKey) {
      onActivate(task.id, "range");
    } else if (pressed !== undefined || event.metaKey || event.ctrlKey) {
      onActivate(task.id, "toggle");
    } else {
      onActivate(task.id, "open");
    }
  };

  const toggleRead = () =>
    controller.run(() => controller.taskActions.unread.toggle(task));

  // A task with pending work asks first, and stays listed until confirmed.
  const archive = () => {
    const action = () => controller.taskActions.archive.archive([task]);

    controller.run(keepFocus ? () => keepFocus(task.id, action) : action);
  };

  // Unpinning can take the row off a filtered list.
  const togglePin = () => {
    const action = () => controller.taskActions.pins.setPinned([task], !pinned);

    controller.run(
      pinned && keepFocus ? () => keepFocus(task.id, action) : action,
    );
  };

  // The container hovers and moves as one, so pointing at an action keeps the
  // row's hover, and the actions slide with the row when the list moves.
  return (
    <ContextMenu.Root disabled={pressed !== undefined}>
      <div
        className="task-row-container"
        data-task-row={task.id}
        onPointerEnter={repaceTitleSlide}
        {...reorder?.container}
      >
        <ContextMenu.Trigger
          render={
            <button
              className="row"
              data-task={task.id}
              data-unread={task.unread ? "" : undefined}
              aria-current={pressed === undefined ? current : undefined}
              aria-pressed={pressed}
              aria-disabled={disabled}
              aria-description={
                task.project !== undefined ? task.repository : undefined
              }
              aria-keyshortcuts={reorder && "Alt+ArrowUp Alt+ArrowDown"}
              onClick={select}
              onFocus={repaceTitleSlide}
              onKeyDown={reorder?.onKeyDown}
            />
          }
        >
          <TaskRowContent task={task} project={project} />
        </ContextMenu.Trigger>
        {reorder && (
          <Icon name="grip-vertical-double" size={10} className="row-grip" />
        )}
        {pressed === undefined && (
          <span className="row-actions">
            <IconButton
              label={pinned ? "Unpin task" : "Pin task"}
              icon={pinned ? "pin-off" : "pin"}
              size={12}
              className="row-action"
              aria-description={task.title}
              onClick={togglePin}
            />
            <IconButton
              label="Archive task"
              icon="archive"
              size={12}
              className="row-action"
              aria-description={task.title}
              onClick={archive}
            />
          </span>
        )}
      </div>
      <MenuPopup contextMenu>
        {onActivate && (
          <ContextMenu.Item onClick={() => onActivate(task.id, "toggle")}>
            Select task
          </ContextMenu.Item>
        )}
        <ContextMenu.Item
          data-action={task.unread ? "mark-read" : "mark-unread"}
          onClick={toggleRead}
        >
          {task.unread ? "Mark read" : "Mark unread"}
        </ContextMenu.Item>
        <ContextMenu.Item
          data-action={pinned ? "unpin" : "pin"}
          onClick={togglePin}
        >
          {pinned ? "Unpin" : "Pin"}
        </ContextMenu.Item>
        <ContextMenu.Item data-action="archive" onClick={archive}>
          Archive
        </ContextMenu.Item>
      </MenuPopup>
    </ContextMenu.Root>
  );
});

type TaskRowContentProps = Pick<TaskRowProps, "task" | "project">;

// The title comes first so screen readers hear it first; CSS puts the icon
// before it. A title too long for the row scrolls to its end on hover or focus.
// The icon tells profiles apart, so the worker's name is for screen readers
// only.
function TaskRowContent({ task, project }: TaskRowContentProps) {
  const worker = labelFromKey(task.worker_profile);
  const checkout = checkoutLabel(task);

  return (
    <>
      <span className="row-title" ref={paceTitleSlide}>
        <span className="row-title-text">
          <span className="row-title-slide">{task.title}</span>
        </span>
      </span>
      <span className="row-worker" title={worker}>
        <Icon
          name={taskWorkerIconName(task.worker_profile)}
          size={10}
          className="row-worker-icon"
        />
        <span className="visually-hidden">{worker}</span>
      </span>
      <TaskRowPlan task={task} />
      <TaskRowSignal task={task} />
      {(project || checkout) && (
        <span className="row-project">
          {project && <span className="text-ellipsis">{project}</span>}
          {checkout && (
            // Keep the tooltip clear of the row actions above it.
            <CheckoutLabel
              checkout={task}
              label={checkout}
              className="row-checkout"
              sideOffset={28}
            />
          )}
        </span>
      )}
      <TaskRowAsk task={task} />
    </>
  );
}

/**
 * The latest turn's question, while the task waits for its answer. The line
 * eases in and out so the row's height changes smoothly.
 */
function TaskRowAsk({ task }: Pick<TaskRowProps, "task">) {
  const { reply } = task;

  const ask =
    reply?.turn === task.turn && composerMode(task) === "idle"
      ? reply.ask
      : undefined;

  return (
    <Presence show={Boolean(ask)} as="span">
      {ask && <span className="row-ask text-ellipsis">{ask}</span>}
    </Presence>
  );
}

/** How far the worker's plan has got, while it has steps left. */
function TaskRowPlan({ task }: Pick<TaskRowProps, "task">) {
  const plan = pinnedPlan(task.plan);
  if (!plan) return null;
  const { done, total } = planProgress(plan.steps);

  return (
    <span className="row-plan">
      <span aria-hidden="true">
        {done}/{total}
      </span>
      <span className="visually-hidden">
        Plan, {done} of {total} steps done
      </span>
    </span>
  );
}

/**
 * One dot at most: a task that needs input, then one at work, then one with
 * something unread. Screen readers hear the unread state and status whichever
 * dot shows. The slot stays for Archive to show in, so the title keeps its
 * width while the dot fades in or out.
 */
function TaskRowSignal({ task }: Pick<TaskRowProps, "task">) {
  const { kind, label } = rowStatus(task);
  const quiet = statusTone(kind) === "quiet";

  const dot = quiet ? (
    task.unread && <UnreadDot />
  ) : (
    <TaskStatusIcon kind={kind} label={label} />
  );

  return (
    <>
      {task.unread && !quiet && <span className="visually-hidden">Unread</span>}
      <span className="row-signal">
        <Presence show={Boolean(dot)} as="span" variant="pop">
          {dot}
        </Presence>
      </span>
      {quiet && <span className="visually-hidden">{label}</span>}
    </>
  );
}
