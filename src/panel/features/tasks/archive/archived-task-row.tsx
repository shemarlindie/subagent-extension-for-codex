import { memo, useRef } from "react";

import { useSnapshot } from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Checkbox } from "../../../shared/components/checkbox/checkbox.tsx";
import { useClampOverflow } from "../../../shared/components/clamped-text/use-clamp-overflow.ts";
import { MiddleEllipsis } from "../../../shared/components/middle-ellipsis.tsx";
import { TooltipWrapper } from "../../../shared/components/tooltip.tsx";
import { CheckoutBadge } from "../../projects/checkout-badge.tsx";
import { CheckoutDetails } from "../../projects/checkout-details.tsx";
import { formatArchivedAt } from "./archived-at.ts";

type ArchivedTaskRowProps = {
  task: Task;
  showCheckout: boolean;
  checked: boolean;
  disabled: boolean;
  onCheck: (id: string, checked: boolean) => void;
};

/** An archived task in a project's archive, with a box to select it. */
export const ArchivedTaskRow = memo(function ArchivedTaskRow({
  task,
  showCheckout,
  checked,
  disabled,
  onCheck,
}: ArchivedTaskRowProps) {
  const host = useSnapshot((state) => state.host);

  const line = useRef<HTMLSpanElement>(null);
  const clipped = useClampOverflow(line, showCheckout, task);

  const archived = task.archived_at
    ? formatArchivedAt(task.archived_at, host)
    : undefined;

  return (
    <li className="archived-task" data-task={task.id}>
      <label className="archived-task-label">
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(value) => onCheck(task.id, value)}
        />
        <span className="archived-task-text">
          <span className="archived-task-title">{task.title}</span>
          {showCheckout && (
            <TooltipWrapper
              label={task.repository}
              triggerLabel={null}
              content={<CheckoutDetails checkout={task} />}
              disabled={!clipped}
            >
              <span
                ref={line}
                className="archived-task-checkout"
                tabIndex={clipped ? 0 : undefined}
              >
                {task.checkout_branch && (
                  <CheckoutBadge
                    label={task.checkout_branch}
                    className="row-checkout"
                  />
                )}
                <span className="visually-hidden">{task.repository}</span>
                <code aria-hidden="true">
                  <MiddleEllipsis text={task.repository} keepEnd={12} />
                </code>
              </span>
            </TooltipWrapper>
          )}
          {archived && (
            <span className="archived-task-meta">
              Archived <time dateTime={task.archived_at}>{archived}</time>
            </span>
          )}
        </span>
      </label>
    </li>
  );
});
