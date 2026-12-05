import type { ReactNode } from "react";

import type { Task } from "../../../app/state/types.ts";
import {
  LoadingSkeleton,
  SkeletonShape,
  SkeletonTextFrame,
} from "../../../shared/components/loading-skeleton/loading-skeleton.tsx";
import { TaskDetailsMeta } from "./task-details-meta.tsx";

type FactKind = "short" | "medium" | "long" | "description" | "changes";

/** Reserve the usual facts while the task loads, then mirror its actual labels. */
const factLayout: Record<
  string,
  readonly [labelSize: string, valueKind: FactKind]
> = {
  "Task ID": ["small", "short"],
  Created: ["small", "long"],
  "Latest activity": ["medium", "long"],
  Description: ["short", "description"],
  Worker: ["small", "medium"],
  "Permission mode": ["medium", "medium"],
  "Permission source": ["medium", "medium"],
  "Approval decision maker": ["long", "medium"],
  Model: ["small", "medium"],
  Reasoning: ["medium", "medium"],
  Workspace: ["small", "long"],
  Changes: ["small", "changes"],
  Repository: ["small", "long"],
  "Workspace strategy": ["medium", "medium"],
  "Base commit": ["small", "medium"],
  Session: ["small", "medium"],
  Turns: ["small", "short"],
  "Runtime used": ["medium", "short"],
  "Estimated cost": ["medium", "short"],
};

export function ChangesSkeleton() {
  return (
    <span className="task-details-changes-skeleton">
      <SkeletonShape className="task-details-changes-count" />
      <SkeletonShape className="task-details-changes-files" />
      <SkeletonShape className="task-details-changes-state" />
    </span>
  );
}

function factValue(kind: FactKind, text?: string): ReactNode {
  if (kind === "description") {
    return (
      <SkeletonTextFrame
        text={text ?? ""}
        className="task-details-skeleton-description-frame"
      >
        <span className="task-details-skeleton-description">
          <SkeletonShape className="task-details-skeleton-value task-details-skeleton-value-long" />
          <SkeletonShape className="task-details-skeleton-value task-details-skeleton-value-medium" />
        </span>
      </SkeletonTextFrame>
    );
  }

  if (kind === "changes") {
    return <ChangesSkeleton />;
  }

  return (
    <SkeletonShape
      className={`task-details-skeleton-value task-details-skeleton-value-${kind}`}
      measureText={text}
    />
  );
}

type TaskDetailsSkeletonProps = {
  task?: Task;
  facts?: Record<string, ReactNode>;
};

/** Mirrors the Details metadata row and facts grid while task data is pending. */
export function TaskDetailsSkeleton({ task, facts }: TaskDetailsSkeletonProps) {
  return (
    <LoadingSkeleton
      label="Loading task details"
      className="task-details task-details-skeleton"
    >
      <TaskDetailsMeta task={task} loading />
      <dl className="facts">
        {Object.keys(facts ?? factLayout).map((label) => {
          const [labelSize, valueKind] = factLayout[label] ?? [
            label.length > 20 ? "long" : "medium",
            "medium",
          ];

          const value = facts?.[label];

          const text =
            typeof value === "number" || typeof value === "string"
              ? String(value)
              : facts && "";

          return (
            <div className="fact" key={label}>
              <dt>
                <SkeletonShape
                  className={`task-details-skeleton-label task-details-skeleton-label-${labelSize}`}
                  measureText={label}
                />
              </dt>
              <dd
                className={
                  valueKind === "description"
                    ? "task-fact-multiline"
                    : undefined
                }
              >
                {factValue(valueKind, text)}
              </dd>
            </div>
          );
        })}
      </dl>
    </LoadingSkeleton>
  );
}
