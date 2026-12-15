import { projectKey } from "../../../../core/shared/projects/project-key.ts";
import {
  modelProvider,
  splitModel,
  taggedModel,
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
import { taskProjects } from "../delegation.ts";

/** The session-memory entry that keeps the composer's draft, one per chat. */
export function newTaskSessionId(conversation?: string) {
  return conversation ?? "draft";
}

/** A draft's first line, which stands in for the title until the task starts. */
export function draftTitle(description = "") {
  return description.trim().split("\n")[0] ?? "";
}

/** Projects a composed task can target. */
export function newTaskProjects(
  state: DelegateFormState,
  scope: "current" | "all" = "current",
) {
  const group =
    scope === "current" ? (state.project ?? state.repository) : undefined;

  const choices = taskProjects(state).filter(
    (row) => row.kind === "repository" && (!group || projectKey(row) === group),
  );

  // A scoped checkout can be approved through its parent alone.
  const { repository, project } = state;

  if (
    repository &&
    !state.projects.some((row) => row.repository === repository)
  ) {
    choices.unshift({ repository, project, kind: "repository" });
  }

  return choices;
}

/** A saved model tagged with its provider, or blank when that provider is disabled. */
function enabledModel(model: string, workers: Worker[]) {
  const owner = modelProvider(model, workers);
  if (!owner) return model;

  return workers.some(({ provider }) => provider === owner)
    ? taggedModel(owner, splitModel(model).model)
    : "";
}

/**
 * The model and reasoning a profile starts with in the composer: its saved
 * settings, which the composer's chips edit. The task runs on the model's
 * provider, and a blank model runs the default provider's.
 */
export function profileValues(
  profile: string,
  defaults: Defaults | undefined,
  workers: Worker[],
): Pick<DelegateValues, "model" | "reasoning_effort"> {
  return {
    model: enabledModel(profileModel(defaults, profile), workers),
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
  projects: ReturnType<typeof newTaskProjects>,
): DelegateValues {
  const repository =
    state.repository ??
    (projects.length === 1 ? projects[0]?.repository : undefined);

  const values = delegateInitialValues({
    dialog: {
      kind: "delegate",
      ...newTask,
      revision: state.scopeKnown ? state.revision : "HEAD",
      ...(repository ? { repository } : {}),
    },
    scope: state,
    draft: {},
  });

  return newTask.statuses.settings === "ready" && values.profile
    ? {
        ...values,
        ...profileValues(values.profile, newTask.defaults, state.workers),
      }
    : values;
}

/**
 * The composer's choices as the Advanced task dialog's draft. Pending defaults
 * are placeholders, so they stay out and Advanced fills them from its reads.
 */
export const advancedDraft = (
  values: DelegateValues,
  permissionKnown: boolean,
) => ({
  description: values.description,
  model: values.model,
  ...(values.repository ? { repository: values.repository } : {}),
  ...(values.profile ? { profile: values.profile } : {}),
  ...(values.reasoning_effort
    ? { reasoning_effort: values.reasoning_effort }
    : {}),
  ...(permissionKnown ? { permission_mode: values.permission_mode } : {}),
});
