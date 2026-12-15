import { titleCase } from "../../../../../core/shared/text.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { workerProfiles } from "../../../../../panel/features/delegation/delegation.ts";
import { view } from "../../ui/view.ts";

/** Profile menus use all workers, even while a project's models load. */
export function profileChoices({
  workers,
  settings,
}: NewTaskState["statuses"]) {
  return {
    ready: workers === "ready" && settings === "ready",
    loading: workers === "loading" || settings === "loading",
    options: workerProfiles(view().state.workers).map((value) => ({
      value,
      label: titleCase(value),
    })),
  };
}

/**
 * Model choices and policy for an approved folder, or outside any project
 * without one. The controller reads each folder once for the current workers.
 */
export function projectWorkers(repository?: string) {
  const { controller, state, local } = view();
  const scope = repository ?? "";
  const key = `workers:${scope}`;

  if (!local.get(key)) {
    local.hold(key, true);
    void controller.projectWorkerReads.load(scope);
  }

  const loaded = state.projectWorkers[scope];

  return {
    workers: loaded ?? (repository ? [] : state.workers),
    pending: !loaded,
  };
}
