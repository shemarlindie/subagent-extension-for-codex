import { Accordion } from "@base-ui/react/accordion";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Task } from "../../../app/state/types.ts";
import { useCollapsedProjects } from "./collapsed-projects.ts";
import { pagedGroups } from "./paged-groups.ts";
import { ProjectGroupMenu } from "./project-group-menu.tsx";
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
  unloaded: (repository: string) => number = () => 0,
  loadMore: (repository: string) => void = () => {},
) {
  const [collapsed, setGroupOpen] = useCollapsedProjects();
  // How many rows each group shows, for groups that show more than the first few.
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const revealed = useRef(current);

  // An empty or single-project list unmounts the accordion.
  if (!tasks.length && limits.size) setLimits(new Map());

  // Choosing a task from outside the list, such as a toast, opens its group.
  useEffect(() => {
    if (revealed.current === current) return;

    revealed.current = current;

    const repository = tasks.find((task) => task.id === current)?.repository;
    if (repository) setGroupOpen(repository, true);
  }, [current, tasks, setGroupOpen]);

  const setGroupLimit = (repository: string, limit?: number) =>
    setLimits((current) => {
      const next = new Map(current);

      if (limit) next.set(repository, limit);
      else next.delete(repository);

      return next;
    });

  const groups = pagedGroups(tasks, search, current, {
    collapsed,
    limit: (repository) => limits.get(repository),
    setLimit: setGroupLimit,
    unloaded,
    loadMore,
  });

  return {
    groups,
    setOpenGroups: (open: string[]) => {
      for (const { repository } of groups) {
        setGroupOpen(repository, open.includes(repository));
      }
    },
  };
}

type ProjectGroupsProps = {
  model: ReturnType<typeof useProjectGroups>;
  projectName: (repository: string) => string;
  /** The project whose next page of read completed tasks is loading. */
  loading?: string;
  renderRows: (tasks: Task[]) => ReactNode;
};

/** The all-projects task list accordion. */
export function ProjectGroups({
  model,
  projectName,
  loading,
  renderRows,
}: ProjectGroupsProps) {
  return (
    <Accordion.Root
      multiple
      value={model.groups.flatMap(({ repository, open }) =>
        open ? [repository] : [],
      )}
      onValueChange={model.setOpenGroups}
    >
      {model.groups.map(({ showMore, showLess, ...group }) => (
        <TaskGroup
          key={group.repository}
          {...group}
          name={projectName(group.repository)}
          loading={loading === group.repository}
          onShowMore={showMore}
          onShowLess={showLess}
          actions={
            <ProjectGroupMenu
              repository={group.repository}
              name={projectName(group.repository)}
            />
          }
          renderRows={renderRows}
        />
      ))}
    </Accordion.Root>
  );
}
