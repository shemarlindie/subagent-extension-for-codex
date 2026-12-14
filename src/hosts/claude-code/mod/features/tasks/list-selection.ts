import {
  applyToSelection,
  selectionCounts,
  selectionTargets,
  selectionView,
  type SelectionAction,
} from "../../../../../panel/features/tasks/list/selection-actions.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { view } from "../../ui/view.ts";
import { leaveListPage } from "./list-view.ts";

const KEY = "list-selection";

type Selection = {
  list: string;
  ids: ReadonlySet<string>;
  notice?: string;
  working?: boolean;
};

/**
 * The tasks picked in the list. Changing the scope, search or filter clears
 * them, and tasks that leave the list leave the selection.
 */
export function listSelection(tasks: Task[], shown: Task[]) {
  const { controller, local, state } = view();
  const list = selectionView(state.scopeVersion, state.search, state.filter);
  const current = () => local.get<Selection>(KEY);
  const saved = current();
  const selection = saved?.list === list ? saved : undefined;

  const selected = selection
    ? tasks.filter((task) => selection.ids.has(task.id))
    : [];

  const ids = new Set(selected.map((task) => task.id));

  if (
    saved &&
    (!selection || (!selection.working && ids.size !== selection.ids.size))
  ) {
    local.hold(KEY, ids.size ? { ...selection, ids } : undefined);
  }

  const save = (ids: Set<string>) =>
    local.set(KEY, ids.size ? { list, ids } : undefined);

  const shownIds = new Set(shown.map((task) => task.id));
  const allShown = shown.length > 0 && shown.every(({ id }) => ids.has(id));

  return {
    ids,
    blocked: Boolean(state.undoPending || selection?.working),
    notice: selection?.notice,
    working: Boolean(selection?.working),
    allShown,
    hidden: selected.filter((task) => !shownIds.has(task.id)).length,
    ...selectionCounts(selected),
    pick: (id: string) => {
      if (controller.getSnapshot().undoPending || current()?.working) return;
      const next = new Set(current()?.ids);
      if (!next.delete(id)) next.add(id);
      save(next);
    },
    done: () => {
      local.set(KEY, undefined);
      leaveListPage();
    },
    toggleShown: () => {
      const next = new Set(ids);

      for (const id of shownIds) {
        if (allShown) next.delete(id);
        else next.add(id);
      }

      save(next);
    },
    apply: async (action: SelectionAction) => {
      const targets = selectionTargets(controller, action, ids);
      if (!targets.length) return;
      const pending = { list, ids, working: true };
      local.set(KEY, pending);
      const result = await applyToSelection(controller, action, ids, targets);

      if (current() === pending) {
        local.set(KEY, result.ids.size ? { list, ...result } : undefined);
      }
    },
  };
}

export type ListSelection = ReturnType<typeof listSelection>;
