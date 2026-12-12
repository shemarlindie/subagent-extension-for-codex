import { Accordion } from "@base-ui/react/accordion";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { MISSING_CHECKOUTS } from "../../../../core/shared/projects/project-key.ts";
import type { Project, Task } from "../../../app/state/types.ts";
import { useCollapsedProjects } from "./collapsed-projects.ts";
import { pagedGroups } from "./paged-groups.ts";
import { ProjectGroupMenu } from "./project-group-menu.tsx";
import type { ProjectTasks } from "./selectors.ts";
import { TaskGroup } from "./task-group.tsx";

/**
 * Determines which rows the accordion shows and which "Select all" can reach.
 * `unloaded` counts a project's tasks the list hasn't loaded, and `loadMore`
 * loads its next page of them.
 */
export function useProjectGroups(
  groups: ProjectTasks[],
  search: string,
  current: string | undefined,
  unloaded: (project: string) => number,
  loadMore: (project: string) => void,
) {
  const [overrides, setGroupOpen] = useCollapsedProjects();
  // How many rows each group shows, for groups that show more than the first few.
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const revealed = useRef(current);

  // An empty or single-project list unmounts the accordion.
  if (!groups.length && limits.size) setLimits(new Map());

  // Choosing a task from outside the list, such as a toast, opens its group.
  useEffect(() => {
    if (revealed.current === current) return;

    revealed.current = current;

    const group = groups.find(({ tasks }) =>
      tasks.some((task) => task.id === current),
    );

    if (group) setGroupOpen(group.project, true);
  }, [current, groups, setGroupOpen]);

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
    groups: pagedGroups(groups, search, current, {
      overrides,
      limit: (project) => limits.get(project),
      setLimit: setGroupLimit,
      unloaded,
      loadMore,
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
