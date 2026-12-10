import type { Worker } from "../../../../../panel/app/state/types.ts";
import { view } from "../../ui/view.ts";

/**
 * Model choices and policy for an approved folder, or outside any project
 * without one. The controller reads each folder once for the current workers.
 */
export function projectWorkers(
  repository: string | undefined,
  fallback: Worker[],
) {
  const { controller, state, local } = view();
  const scope = repository ?? "";
  const basis = [state.projects, state.workers] as const;
  const key = `workers:${scope}`;
  const read = local.get<typeof basis | undefined>(key, undefined);

  if (read?.[0] !== basis[0] || read[1] !== basis[1]) {
    local.hold(key, basis);
    void controller.projectWorkerReads.load(scope);
  }

  const loaded = state.projectWorkers[scope];

  return {
    workers: loaded ?? (repository ? [] : fallback),
    pending: !loaded,
  };
}
