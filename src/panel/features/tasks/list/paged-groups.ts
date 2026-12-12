import { READ_COMPLETED_PAGE_SIZE } from "../../../../core/shared/tasks/read-completed-pages.ts";
import type { Task } from "../../../app/state/types.ts";
import { GROUP_ROW_LIMIT, groupRows, tasksByProject } from "./selectors.ts";

export const COLLAPSED_PROJECTS_KEY = "dw_collapsed_projects";

type GroupState = {
  collapsed: ReadonlySet<string>;
  limit: (repository: string) => number | undefined;
  setLimit: (repository: string, limit?: number) => void;
  unloaded: (repository: string) => number;
  loadMore: (repository: string) => void;
};

/** The visible rows and paging actions for each project in the all-projects list. */
export function pagedGroups(
  tasks: Task[],
  search: string,
  current: string | undefined,
  state: GroupState,
) {
  const groups = tasksByProject(tasks);
  const capped = !search && groups.length > 1;

  return groups.map(({ repository, tasks }) => {
    const limit = state.limit(repository) ?? GROUP_ROW_LIMIT;

    const rows = capped
      ? groupRows(tasks, current, limit)
      : { shown: tasks, hidden: [] };

    const unloaded = state.unloaded(repository);

    return {
      repository,
      tasks,
      ...rows,
      unloaded,
      open: !state.collapsed.has(repository),
      canShowLess:
        capped &&
        limit > GROUP_ROW_LIMIT &&
        groupRows(tasks, current).hidden.length > 0,
      showMore: () => {
        state.setLimit(repository, limit + READ_COMPLETED_PAGE_SIZE);

        // Read another page only when the rows on hand can't fill it.
        if (unloaded && rows.hidden.length < READ_COMPLETED_PAGE_SIZE) {
          state.loadMore(repository);
        }
      },
      showLess: () => state.setLimit(repository),
    };
  });
}
