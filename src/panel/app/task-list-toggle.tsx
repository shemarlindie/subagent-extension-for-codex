import { Button } from "../shared/components/button/button.tsx";
import { Icon } from "../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../shared/components/tooltip.tsx";
import { useController, useSnapshot } from "./state/controller-context.tsx";
import { visibleTasks } from "./state/selectors.ts";
import type { TaskRail } from "./task-layout.tsx";

export type TaskListToggleProps = {
  rail: Pick<TaskRail, "collapsed" | "toggle" | "narrow">;
};

export function TaskListToggle({ rail }: TaskListToggleProps) {
  const controller = useController();

  const { selected, newTask, hasTasks } = useSnapshot(
    ["selected", "newTask"],
    (state) => ({ hasTasks: visibleTasks(state).length > 0 }),
  );

  const listHidden = rail.narrow
    ? Boolean(selected || newTask)
    : rail.collapsed;

  const label = listHidden ? "Show task list" : "Hide task list";

  function toggle() {
    if (!rail.narrow) return rail.toggle();

    if (listHidden) {
      controller.selection.back();
    } else {
      const state = controller.getSnapshot();
      const tasks = visibleTasks(state);

      const task =
        tasks.find((task) => task.id === state.previousTask) ?? tasks[0];

      if (task) controller.run(() => controller.selection.select(task.id));
    }
  }

  return (
    <TooltipWrapper label={label}>
      <Button
        variant="ghost"
        className="toolbar-icon-button task-rail-toggle"
        aria-label={label}
        aria-expanded={!listHidden}
        aria-controls="task-rail"
        disabled={rail.narrow && !listHidden && !hasTasks}
        onClick={toggle}
      >
        <Icon name={listHidden ? "sidebar" : "sidebar-filled"} size={14} />
      </Button>
    </TooltipWrapper>
  );
}
