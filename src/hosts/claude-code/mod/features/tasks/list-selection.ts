import {
  applyToSelection,
  selectionCounts,
  selectionTargets,
  type SelectionAction,
} from "../../../../../panel/features/tasks/list/selection-actions.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { view } from "../../ui/view.ts";

const KEY = "list-selection";

type Selection = {
  ids: ReadonlySet<string>;
  notice?: string;
  working?: boolean;
};

/**
 * The tasks picked in the list, which end with the last one that leaves it.
 * Undefined while the user isn't selecting.
 */
export function listSelection(tasks: Task[], shown: Task[]) {
  const { controller, local } = view();
  const selection = local.get<Selection | undefined>(KEY, undefined);
  const selected = tasks.filter((task) => selection?.ids.has(task.id));
  const blocked = Boolean(controller.getSnapshot().undoPending);

  const pick = (id: string) => {
    const ids = new Set(local.get<Selection | undefined>(KEY, undefined)?.ids);
    if (!ids.delete(id)) ids.add(id);
    local.set(KEY, ids.size ? { ids } : undefined);
  };

  if (!selection || (!selection.working && !selected.length)) return { pick };

  const ids = new Set(selected.map((task) => task.id));
  const shownIds = shown.map((task) => task.id);
  const allShown = shownIds.length > 0 && shownIds.every((id) => ids.has(id));

  return {
    pick,
    active: {
      ids,
      blocked: blocked || Boolean(selection.working),
      notice: selection.notice,
      working: Boolean(selection.working),
      allShown,
      hidden: selected.filter((task) => !shownIds.includes(task.id)).length,
      ...selectionCounts(selected),
      exit: () => local.set(KEY, undefined),
      toggleShown: () => {
        const next = new Set(ids);

        for (const id of shownIds) {
          if (allShown) next.delete(id);
          else next.add(id);
        }

        local.set(KEY, next.size ? { ids: next } : undefined);
      },
      apply: async (action: SelectionAction) => {
        const targets = selectionTargets(controller, action, ids);
        if (!targets.length) return;
        local.set(KEY, { ids, working: true });

        local.set(
          KEY,
          await applyToSelection(controller, action, ids, targets),
        );
      },
    },
  };
}
