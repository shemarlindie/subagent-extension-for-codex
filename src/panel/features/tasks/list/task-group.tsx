import { Accordion } from "@base-ui/react/accordion";
import { useId, type ReactNode } from "react";

import type { Task } from "../../../app/state/types.ts";
import {
  Button,
  buttonClass,
} from "../../../shared/components/button/button.tsx";
import { GroupSignals } from "./group-signals.tsx";

type TaskGroupProps = {
  repository: string;
  name: string;
  /** Every task the group lists, including rows "Show more" hides. */
  tasks: Task[];
  shown: Task[];
  hidden: Task[];
  canShowLess: boolean;
  onExpandedChange: (expanded: boolean) => void;
  open: boolean;
  /** Controls at the end of the header, such as the project's menu. */
  actions?: ReactNode;
  renderRow: (task: Task) => ReactNode;
};

/**
 * A project's tasks in the task list accordion, under a header that sticks
 * while its rows scroll past. Long groups stop at a few rows until "Show
 * more". Collapsed headers and "Show more" flag hidden unread tasks and tasks
 * waiting on input.
 */
export function TaskGroup({
  repository,
  name,
  tasks,
  shown,
  hidden,
  canShowLess,
  onExpandedChange,
  open,
  actions,
  renderRow,
}: TaskGroupProps) {
  const id = useId();

  return (
    <Accordion.Item
      value={repository}
      className="task-group"
      role="group"
      aria-labelledby={id}
    >
      <div className="task-group-header" data-task-group={repository}>
        <Accordion.Header className="task-group-heading">
          <Accordion.Trigger
            className={buttonClass("ghost", { className: "task-group-toggle" })}
          >
            <span className="text-ellipsis" id={id} title={name}>
              {name}
            </span>
            <span className="task-group-count">
              {tasks.length}
              <span className="visually-hidden">
                {tasks.length === 1 ? " task" : " tasks"}
              </span>
            </span>
            <span className="task-group-signals">
              {!open && <GroupSignals tasks={tasks} />}
            </span>
          </Accordion.Trigger>
        </Accordion.Header>
        {actions}
      </div>
      <Accordion.Panel className="task-group-panel collapse-panel">
        {shown.map((task) => renderRow(task))}
        {hidden.length > 0 && (
          <Button
            variant="ghost"
            className="task-group-more"
            onClick={() => onExpandedChange(true)}
          >
            Show {hidden.length} more
            <GroupSignals tasks={hidden} tooltips />
          </Button>
        )}
        {canShowLess && (
          <Button
            variant="ghost"
            className="task-group-more"
            onClick={() => onExpandedChange(false)}
          >
            Show less
          </Button>
        )}
      </Accordion.Panel>
    </Accordion.Item>
  );
}
