import {
  modelProvider,
  splitModel,
} from "../../../../core/shared/providers/model-provider.ts";
import { profileModel } from "../../../../core/shared/settings/model-defaults.ts";
import { settingAt } from "../../../../core/shared/settings/setting-path.ts";
import { scalarText } from "../../../../core/shared/text.ts";
import type { NewTaskState, Worker } from "../../../app/state/types.ts";
import type { Defaults } from "../../settings/types.ts";
import {
  delegateInitialValues,
  type DelegateFormState,
} from "../delegate-initial-values.ts";
import type { DelegateValues } from "../delegate-values.ts";
import {
  taskProjects,
  workerChoice,
  type ProjectTargetState,
} from "../delegation.ts";

/** The session-memory entry that keeps the composer's draft, one per chat. */
export function newTaskSessionId(conversation?: string) {
  return conversation ?? "draft";
}

/** A draft's first line, which stands in for the title until the task starts. */
export function draftTitle(description = "") {
  return description.trim().split("\n")[0] ?? "";
}

/** Projects a composed task can target. */
export function newTaskProjects(state: ProjectTargetState) {
  return taskProjects(state).filter((project) => project.kind === "repository");
}

/**
 * The model and reasoning a profile starts with in the composer: its saved
 * settings, which the composer's chips edit. Blank inherits the provider's.
 * The model comes without its provider tag, and only when it belongs to the
 * worker's provider.
 */
export function profileValues(
  worker: string,
  defaults: Defaults | undefined,
  workers: Worker[],
): Pick<DelegateValues, "model" | "reasoning_effort"> {
  const { provider, profile = "" } = workerChoice(worker);
  const model = profileModel(defaults, profile);
  const owner = modelProvider(model, workers);

  return {
    model: !owner || owner === provider ? splitModel(model).model : "",
    reasoning_effort:
      scalarText(
        settingAt(defaults, `models.profiles.${profile}.reasoning_effort`),
      ) || "default",
  };
}

/**
 * The composer's starting values: the scoped project (or the only one), the
 * default worker profile with its saved settings and the same settings defaults as
 * the Advanced task dialog. Values that depend on pending reads stay blank
 * until they load.
 */
export function newTaskInitialValues(
  newTask: NewTaskState,
  state: DelegateFormState,
): DelegateValues {
  const projects = newTaskProjects(state);

  const repository =
    state.repository ??
    (projects.length === 1 ? projects[0]?.repository : undefined);

  const values = delegateInitialValues({
    dialog: {
      kind: "delegate-loading",
      ...newTask,
      ...(repository ? { repository } : {}),
    },
    scope: state,
    draft: {},
  });

  return newTask.statuses.settings === "ready" && values.worker
    ? {
        ...values,
        ...profileValues(values.worker, newTask.defaults, state.workers),
      }
    : values;
}
