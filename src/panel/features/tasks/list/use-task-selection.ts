import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import {
  applyToSelection,
  selectionCounts,
  selectionTargets,
  type SelectionAction,
} from "./selection-actions.ts";
import { listedTask } from "./selectors.ts";

export type TaskRowClick = "open" | "toggle" | "range";

type Selection = {
  ids: ReadonlySet<string>;
  anchor?: string;
  /** Tasks added by the current Shift range, excluding earlier selections. */
  range?: string[];
  notice?: string;
};

function extendSelection(
  selection: Selection | undefined,
  shown: Task[],
  from: string | undefined,
  to: string,
): Selection {
  const ids = new Set(selection?.ids);
  const order = shown.map((task) => task.id);
  const anchor = from === undefined ? -1 : order.indexOf(from);
  const target = order.indexOf(to);

  if (anchor < 0 || target < 0) {
    ids.add(to);

    return { ids, anchor: to };
  }

  // Moving the range endpoint preserves independent picks and rows now hidden.
  const shownIds = new Set(order);

  for (const id of selection?.range ?? []) {
    if (shownIds.has(id)) ids.delete(id);
  }

  const range = order
    .slice(Math.min(anchor, target), Math.max(anchor, target) + 1)
    .filter((id) => !ids.has(id));

  for (const id of range) ids.add(id);

  return { ids, anchor: from, range };
}

/** Keeps bulk selection local to this list view and independent of the inspector. */
export function useTaskSelection(view: string, tasks: Task[], shown: Task[]) {
  const controller = useController();
  const [previousView, setPreviousView] = useState(view);
  const [selection, setSelection] = useState<Selection>();
  const [working, setWorking] = useState(false);
  // Selection waits while any change saves or an undo step runs.
  const blocked = Boolean(useSnapshot((state) => state.undoPending));
  const shownRows = useRef(shown);
  const lastOpenedRow = useRef<string>(undefined);

  // A stable row handler keeps memoized rows from rendering on every toggle.
  useLayoutEffect(() => {
    shownRows.current = shown;
  }, [shown]);

  useLayoutEffect(() => {
    lastOpenedRow.current = undefined;
  }, [view]);

  const selected = selection
    ? tasks.filter((task) => selection.ids.has(task.id))
    : [];

  if (view !== previousView) {
    setPreviousView(view);
    setSelection(undefined);
  } else if (
    !working &&
    selection &&
    (selected.length < selection.ids.size || !selected.length)
  ) {
    // Tasks that left the list drop out, and an empty selection ends.
    setSelection(
      selected.length
        ? { ...selection, ids: new Set(selected.map((task) => task.id)) }
        : undefined,
    );
  }

  const clickRow = useCallback(
    (id: string, action: TaskRowClick) => {
      if (action === "open") {
        lastOpenedRow.current = id;
        controller.run(() => controller.selection.select(id));

        return;
      }

      if (controller.getSnapshot().undoPending) return;

      const shown = shownRows.current;
      const opened = lastOpenedRow.current;
      lastOpenedRow.current = undefined;

      // A plain row click can start a range. A task opened elsewhere cannot.
      const anchor =
        opened === listedTask(controller.getSnapshot()) ? opened : undefined;

      setSelection((current) => {
        if (action === "range") {
          return extendSelection(
            current,
            shown,
            current ? current.anchor : anchor,
            id,
          );
        }

        const ids = new Set(current?.ids);
        if (ids.has(id)) ids.delete(id);
        else ids.add(id);

        return { ids, anchor: id };
      });
    },
    [controller],
  );

  const toggleShown = (checked: boolean) => {
    if (blocked) return;

    setSelection((current) => {
      if (!current) return current;
      const ids = new Set(current.ids);

      for (const { id } of shown) {
        if (checked) ids.add(id);
        else ids.delete(id);
      }

      return { ids, anchor: current.anchor };
    });
  };

  const apply = async (action: SelectionAction) => {
    if (!selection || controller.getSnapshot().undoPending) return;

    const targets = selectionTargets(controller, action, selection.ids);
    if (!targets.length) return;

    setWorking(true);
    const pending = { ids: selection.ids, anchor: selection.anchor };
    setSelection(pending);

    const result = await applyToSelection(
      controller,
      action,
      pending.ids,
      targets,
    );

    setSelection((current) =>
      current === pending ? { ...pending, ...result } : current,
    );

    setWorking(false);
  };

  const exit = useCallback(() => setSelection(undefined), []);
  const shownCount = shown.filter((task) => selection?.ids.has(task.id)).length;

  return {
    ids: selection?.ids,
    anchor: selection?.anchor,
    notice: selection?.notice,
    working,
    blocked,
    shownCount,
    hiddenCount: selected.length - shownCount,
    ...selectionCounts(selected),
    exit,
    clickRow,
    toggleShown,
    apply,
  };
}
