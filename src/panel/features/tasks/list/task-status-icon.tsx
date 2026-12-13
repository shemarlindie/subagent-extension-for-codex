import { memo } from "react";

import type { RowKind } from "../../../../core/shared/tasks/task-status.ts";
import { statusTone } from "./task-status.ts";

interface TaskStatusIconProps {
  kind: RowKind;
  label: string;
  decorative?: boolean;
}

/** Memoized, so Chat's status line stays still while a reply streams. */
export const TaskStatusIcon = memo(function TaskStatusIcon({
  kind,
  label,
  decorative = false,
}: TaskStatusIconProps) {
  return (
    <span
      className={`row-status-icon dot ${kind}`}
      data-tone={statusTone(kind)}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
      title={decorative ? undefined : label}
    />
  );
});
