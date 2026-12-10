import { useState, type DragEvent, type KeyboardEvent } from "react";

import { useController } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";

/** What a pinned row needs to move within the Pinned group. */
export type RowReorder = {
  /** Lets the row's container be dragged and shows where a drop lands. */
  container: {
    draggable: true;
    "data-dragging"?: true;
    "data-drop"?: "before" | "after";
    onDragStart: (event: DragEvent<HTMLDivElement>) => void;
    onDragOver: (event: DragEvent<HTMLDivElement>) => void;
    onDragEnd: () => void;
  };
  /** Moves the row on Alt+Up or Alt+Down. */
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
};

/** The pinned task being dragged and the insertion point it's over. */
type PinnedDrag = { id: string; over?: number };

/**
 * Moves pinned tasks by dragging or with Alt+Up/Down, as queued messages
 * move. Returns each row's reorder props, and the group's drop handlers.
 */
export function usePinnedReorder(tasks: Task[], enabled: boolean) {
  const controller = useController();
  const [drag, setDrag] = useState<PinnedDrag>();

  /**
   * Moves a task to `index` among the other rows, resolving whether it moved.
   * Search can hide pinned tasks, so it goes before a shown row, or last.
   */
  const move = async (task: Task, index: number) => {
    const others = tasks.filter((t) => t.id !== task.id);

    const result = await controller.taskActions.pins.move(
      task,
      others[index]?.id,
    );

    return result.task_ids.length > 0;
  };

  const drop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const from = tasks.findIndex((task) => task.id === drag?.id);
    const task = tasks[from];

    setDrag(undefined);
    if (!task || drag?.over === undefined) return;

    // The insertion point counts the dragged row, which leaves its place.
    const to = drag.over > from ? drag.over - 1 : drag.over;
    if (to !== from) controller.run(() => move(task, to));
  };

  const moveOnKey = (
    event: KeyboardEvent<HTMLButtonElement>,
    task: Task,
    index: number,
  ) => {
    const offset = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!event.altKey || !offset) return;

    event.preventDefault();
    const to = index + offset;
    if (to < 0 || to >= tasks.length) return;
    const row = event.currentTarget;

    controller.run(async () => {
      // Moving the row in the DOM can drop its focus.
      if (await move(task, to)) row.focus({ preventScroll: true });
    });
  };

  const dropEdge = (index: number) => {
    if (drag?.over === index) return "before";
    if (drag?.over === index + 1 && index === tasks.length - 1) return "after";

    return undefined;
  };

  const row = (task: Task, index: number): RowReorder => ({
    container: {
      draggable: true,
      "data-dragging": drag?.id === task.id || undefined,
      "data-drop": dropEdge(index),
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", task.title);
        setDrag({ id: task.id });
      },
      onDragOver: (event) => {
        // The pointer's half of the row picks the insertion point.
        const box = event.currentTarget.getBoundingClientRect();
        const over = index + (event.clientY > box.top + box.height / 2 ? 1 : 0);
        if (drag && drag.over !== over) setDrag({ ...drag, over });
      },
      onDragEnd: () => setDrag(undefined),
    },
    onKeyDown: (event) => moveOnKey(event, task, index),
  });

  return {
    /** A row's reorder props, unless the group can't reorder. */
    row: enabled && tasks.length > 1 ? row : () => undefined,
    group: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (drag) event.preventDefault();
      },
      onDrop: drop,
    },
  };
}
