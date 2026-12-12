import { Button } from "../shared/components/button/button.tsx";
import { Icon } from "../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../shared/components/tooltip.tsx";
import { useController, useSnapshot } from "./state/controller-context.tsx";
import { narrowInspectorShown } from "./state/selection.ts";
import { visibleTasks } from "./state/selectors.ts";
import type { TaskRail } from "./task-layout.tsx";

export type TaskListToggleProps = {
  rail: Pick<TaskRail, "collapsed" | "toggle" | "narrow">;
};

export function TaskListToggle({ rail }: TaskListToggleProps) {
  const controller = useController();

  const { inspectorShown, returnTo } = useSnapshot((state) => {
    const inspectorShown = narrowInspectorShown(state);
    if (state.selected) return { inspectorShown, returnTo: state.selected };
    const tasks = visibleTasks(state);
    const previous = tasks.find((task) => task.id === state.previousTask);

    return {
      inspectorShown,
      returnTo: previous?.id ?? tasks[0]?.id,
    };
  });

  const listHidden = rail.narrow ? inspectorShown : rail.collapsed;
  const label = listHidden ? "Show task list" : "Hide task list";

  function toggle() {
    if (!rail.narrow) return rail.toggle();

    if (listHidden) {
      controller.selection.showList();
    } else if (returnTo) {
      controller.run(() => controller.selection.select(returnTo));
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
        disabled={rail.narrow && !listHidden && !returnTo}
        onClick={toggle}
      >
        <Icon name={listHidden ? "sidebar" : "sidebar-filled"} size={14} />
      </Button>
    </TooltipWrapper>
  );
}
