import { Accordion } from "@base-ui/react/accordion";
import { useId, type ReactNode } from "react";

import { MISSING_CHECKOUTS } from "../../../../core/shared/projects/project-key.ts";
import type { Task } from "../../../app/state/types.ts";
import {
  Button,
  buttonClass,
} from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { GroupSignals } from "./group-signals.tsx";
import { ShowMoreRow } from "./show-more-row.tsx";

type TaskGroupProps = {
  project: string;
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
  renderRows: (tasks: Task[]) => ReactNode;
};

/**
 * A project's tasks in the task list accordion, under a header that sticks
 * while its rows scroll past. Long groups stop at a few rows, and "Show more"
 * reveals the next ones, loading read completed tasks the list left out when
 * it runs short. "Show less" shares its row. Collapsed headers and "Show more"
 * flag hidden unread tasks and tasks waiting on input.
 */
export function TaskGroup({
  project,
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
  renderRows,
}: TaskGroupProps) {
  const id = useId();
  const missing = project === MISSING_CHECKOUTS;
  const count = tasks.length + unloaded;
  const more = hidden.length > 0 || unloaded > 0;

  return (
    <Accordion.Item
      value={project}
      className="task-group"
      role="group"
      aria-labelledby={id}
    >
      <div className="task-group-header" data-task-group={project}>
        <Accordion.Header className="task-group-heading">
          <Accordion.Trigger
            className={buttonClass("ghost", { className: "task-group-toggle" })}
          >
            {missing && <Icon name="circle-dashed" size={10} />}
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
        {missing && (
          <p className="task-group-note">
            {count === 1
              ? "This task couldn’t be matched to a project because its original folder is missing."
              : "These tasks couldn’t be matched to a project because their original folders are missing."}
          </p>
        )}
        {renderRows(shown)}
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
