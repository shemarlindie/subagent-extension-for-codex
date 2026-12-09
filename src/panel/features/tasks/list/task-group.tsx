import { Accordion } from "@base-ui/react/accordion";
import { useId, type ReactNode } from "react";

import type { Task } from "../../../app/state/types.ts";
import {
  Button,
  buttonClass,
} from "../../../shared/components/button/button.tsx";
import { GroupSignals } from "./group-signals.tsx";
import { ShowMoreRow } from "./show-more-row.tsx";

type TaskGroupProps = {
  repository: string;
  name: string;
  /** Every task the group lists, including rows "Show more" hides. */
  tasks: Task[];
  shown: Task[];
  hidden: Task[];
  /** Read completed tasks the list hasn't loaded. */
  unloaded: number;
  /** Whether the next page of them is loading. */
  loading: boolean;
  canShowLess: boolean;
  onShowMore: () => void;
  onShowLess: () => void;
  open: boolean;
  /** Controls at the end of the header, such as the project's menu. */
  actions?: ReactNode;
  renderRow: (task: Task) => ReactNode;
};

/**
 * A project's tasks in the task list accordion, under a header that sticks
 * while its rows scroll past. Long groups stop at a few rows, and "Show more"
 * reveals the next ones, loading read completed tasks the list left out when
 * it runs short. "Show less" shares its row. Collapsed headers and "Show more"
 * flag hidden unread tasks and tasks waiting on input.
 */
export function TaskGroup({
  repository,
  name,
  tasks,
  shown,
  hidden,
  unloaded,
  loading,
  canShowLess,
  onShowMore,
  onShowLess,
  open,
  actions,
  renderRow,
}: TaskGroupProps) {
  const id = useId();
  const count = tasks.length + unloaded;
  const more = hidden.length > 0 || unloaded > 0;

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
              {count}
              <span className="visually-hidden">
                {count === 1 ? " task" : " tasks"}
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
        {(more || canShowLess) && (
          <div className="task-group-footer">
            {more && (
              <ShowMoreRow
                hidden={hidden}
                unloaded={unloaded}
                loading={loading}
                onShowMore={onShowMore}
              />
            )}
            {canShowLess && (
              <Button
                variant="ghost"
                className="task-group-less"
                onClick={onShowLess}
              >
                Show less
              </Button>
            )}
          </div>
        )}
      </Accordion.Panel>
    </Accordion.Item>
  );
}
