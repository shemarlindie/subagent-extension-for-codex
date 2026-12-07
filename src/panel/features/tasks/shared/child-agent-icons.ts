import type { ChildLifecycle } from "../../../../core/shared/events/child-agent.ts";
import type { IconName } from "../../../shared/components/icons/icons.tsx";

/**
 * The icon for each point in a child agent's lifecycle, shared by Chat child
 * cards and Activity lifecycle markers. A child that finished with an error
 * still shows as finished, and its row or card reports the failure.
 */
export const childLifecycleIcons = {
  started: "child-agent",
  completed: "child-agent-finished",
  interrupted: "child-agent-interrupted",
} as const satisfies Record<ChildLifecycle["kind"], IconName>;
