import { Accordion } from "@base-ui/react/accordion";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  MISSING_CHECKOUTS,
  projectKey,
} from "../../../../core/shared/projects/project-key.ts";
import { READ_COMPLETED_PAGE_SIZE } from "../../../../core/shared/tasks/read-completed-pages.ts";
import type { Project, Task } from "../../../app/state/types.ts";
import { useCollapsedProjects } from "./collapsed-projects.ts";
import { ProjectGroupMenu } from "./project-group-menu.tsx";
import { GROUP_ROW_LIMIT, groupRows, tasksByProject } from "./selectors.ts";
import { TaskGroup } from "./task-group.tsx";

/**
 * Determines which rows the accordion shows and which "Select all" can reach.
 * `unloaded` counts a project's tasks the list hasn't loaded, and `loadMore`
 * loads its next page of them.
 */
export function useProjectGroups(
  tasks: Task[],
  search: string,
  current?: string,
  unloaded: (project: string) => number = () => 0,
  loadMore: (project: string) => void = () => {},
) {
  const groups = tasksByProject(tasks);
  const capped = !search && groups.length > 1;
  const [isOpen, setGroupOpen] = useCollapsedProjects();
  // How many rows each group shows, for groups that show more than the first few.
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const revealed = useRef(current);

  // An empty or single-project list unmounts the accordion.
  if (!groups.length && limits.size) setLimits(new Map());

  // Choosing a task from outside the list, such as a toast, opens its group.
  useEffect(() => {
    if (revealed.current === current) return;

    revealed.current = current;

    const task = tasks.find((task) => task.id === current);
    if (task) setGroupOpen(projectKey(task), true);
  }, [current, tasks, setGroupOpen]);

  const setOpenGroups = (open: string[]) => {
    for (const { project } of groups) {
      setGroupOpen(project, open.includes(project));
    }
  };

  const setGroupLimit = (project: string, limit?: number) =>
    setLimits((current) => {
      const next = new Map(current);

      if (limit) next.set(project, limit);
      else next.delete(project);

      return next;
    });

  return {
    groups: groups.map(({ project, tasks }) => {
      const limit = limits.get(project) ?? GROUP_ROW_LIMIT;

      const rows = capped
        ? groupRows(tasks, current, limit)
        : { shown: tasks, hidden: [] };

      const left = unloaded(project);

      return {
        project,
        tasks,
        ...rows,
        unloaded: left,
        canShowLess:
          capped &&
          limit > GROUP_ROW_LIMIT &&
          groupRows(tasks, current).hidden.length > 0,
        open: isOpen(project),
        // Shows the next rows, as many as a page of read completed tasks
        // holds, and loads a page when the loaded rows can't fill them.
        showMore: () => {
          setGroupLimit(project, limit + READ_COMPLETED_PAGE_SIZE);

          if (left && rows.hidden.length < READ_COMPLETED_PAGE_SIZE) {
            loadMore(project);
          }
        },
        showLess: () => setGroupLimit(project),
      };
    }),
    setOpenGroups,
  };
}

type ProjectGroupsProps = {
  model: ReturnType<typeof useProjectGroups>;
  choices: Map<string, Project>;
  projectName: (project: string) => string;
  /** The project whose next page of read completed tasks is loading. */
  loading?: string;
  renderRows: (tasks: Task[]) => ReactNode;
};

/** The all-projects task list accordion. */
export function ProjectGroups({
  model,
  choices,
  projectName,
  loading,
  renderRows,
}: ProjectGroupsProps) {
  return (
    <Accordion.Root
      multiple
      value={model.groups.flatMap(({ project, open }) =>
        open ? [project] : [],
      )}
      onValueChange={model.setOpenGroups}
    >
      {model.groups.map(({ showMore, showLess, ...group }) => (
        <TaskGroup
          key={group.project}
          {...group}
          name={projectName(group.project)}
          loading={loading === group.project}
          onShowMore={showMore}
          onShowLess={showLess}
          actions={
            group.project !== MISSING_CHECKOUTS && (
              <ProjectGroupMenu
                target={choices.get(group.project)}
                project={group.project}
                name={projectName(group.project)}
              />
            )
          }
          renderRows={renderRows}
        />
      ))}
    </Accordion.Root>
  );
}
