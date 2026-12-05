import { useEffect } from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import type { Worker } from "../../app/state/types.ts";

/** Stable, so a pending read doesn't render memoized fields again. */
const NO_WORKERS: Worker[] = [];

/** Model choices and policy for a form's approved folder or the global scope. */
export function useProjectWorkers(
  repository: string | undefined,
  fallback: Worker[],
  enabled = true,
) {
  const controller = useController();

  // The empty scope is the catalog outside any project.
  const scope = repository ?? "";
  const loaded = useSnapshot((state) => state.projectWorkers[scope]);

  // A change to either list invalidates scoped results, including pending reads.
  const { projects, workers } = useSnapshot(["projects", "workers"]);

  useEffect(() => {
    if (enabled) void controller.projectWorkerReads.load(scope);
  }, [controller, scope, enabled, projects, workers]);

  return {
    workers: loaded ?? (enabled && repository ? NO_WORKERS : fallback),
    pending: enabled && !loaded,
  };
}
