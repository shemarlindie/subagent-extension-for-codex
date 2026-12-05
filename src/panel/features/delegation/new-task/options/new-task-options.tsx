import { useEffect, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import {
  aboveEffortCap,
  modelAllowed,
  modelName,
  MODELS_LIMITED,
} from "../../../../../core/shared/providers/policy.ts";
import { useSnapshot } from "../../../../app/state/controller-context.tsx";
import type {
  NewTaskState,
  Snapshot,
  Worker,
} from "../../../../app/state/types.ts";
import { useAutoList } from "../../../../shared/components/motion/auto-list.ts";
import type { DelegateFormState } from "../../delegate-initial-values.ts";
import type { DelegateValues } from "../../delegate-values.ts";
import { workerChoice } from "../../delegation.ts";
import { modelDefaults } from "../../model-defaults.ts";
import {
  compactPermissionLabel,
  permissionChipLabel,
} from "../../permission-label.ts";
import { compactReasoningLabel } from "../../setting-labels.ts";
import { useTaskPermission } from "../../task-permission.ts";
import type { useProjectWorkers } from "../../use-project-workers.ts";
import { newTaskProjects, profileValues } from "../new-task-values.ts";
import { ModelChip, modelChipLabel } from "./model-chip.tsx";
import { PermissionChip } from "./permission-chip.tsx";
import { ProfileChip } from "./profile-chip.tsx";
import { ProfileSettingsToggle } from "./profile-settings-toggle.tsx";
import { ProjectChip } from "./project-chip.tsx";
import { ReasoningChip, reasoningChipLabel } from "./reasoning-chip.tsx";

type NewTaskOptionsProps = {
  newTask: NewTaskState;
  state: DelegateFormState;
  project: ReturnType<typeof useProjectWorkers>;
  /** The `provider:profile` worker the draft runs on. */
  worker: string;
};

type ResolvedOptions = ReturnType<typeof resolvedOptions>;

/** Why the model list, which lists every worker's models, is shorter than usual. */
function modelsFooter(workers: Worker[]) {
  if (workers.some((worker) => worker.model_discovery_error)) {
    return "Couldn't load every model list. Use More options to enter a model ID.";
  }

  return workers.some((worker) => worker.policy?.available_models)
    ? MODELS_LIMITED
    : undefined;
}

/** What the selected worker resolves to, once settings have loaded. */
function resolvedOptions(
  newTask: NewTaskState,
  state: Pick<Snapshot, "workers">,
  worker: string,
  model: string,
) {
  const resolved = newTask.defaults
    ? modelDefaults(newTask.defaults, state.workers, worker, model)
    : undefined;

  const { workerInfo, providerModel, runtimeModel } = resolved ?? {};
  const models = workerInfo?.models ?? [];
  const policy = workerInfo?.policy;

  const allowed = providerModel && modelAllowed(policy, models, providerModel);

  return {
    models,
    modelExcluded: !modelAllowed(policy, models, splitModel(model).model),
    workerInfo,
    reasoning: resolved?.providerReasoning,
    supported: resolved?.supported ?? [],
    cap: resolved?.cap,
    modelsFooter: modelsFooter(state.workers),
    // The model and reasoning chips edit the profile's settings, so Default
    // clears them and inherits the provider's, or the runtime default.
    model: allowed ? providerModel : runtimeModel,
  };
}

/**
 * The model, reasoning and permission in effect: abbreviated for the
 * summary (`Sonnet 5.5 · H · Ask`) and in full, as the chips read them, for
 * its label.
 */
function settingsSummary(
  resolved: ResolvedOptions,
  workers: Worker[],
  { options, inheritedMode }: ReturnType<typeof useTaskPermission>,
  [model = "", reasoning = "default", permission = ""]: string[],
) {
  const modelLabel = modelChipLabel(
    resolved.models,
    workers,
    model,
    resolved.model,
  );

  const supportsReasoning = resolved.supported.length > 0;
  const reasoningShort = compactReasoningLabel(reasoning, resolved.reasoning);
  const reasoningText = reasoningChipLabel(reasoning, resolved.reasoning);
  const permissionText = permissionChipLabel(options, permission);

  // The summary names the mode an inherited choice runs.
  const runs =
    permission === "inherit" && inheritedMode
      ? permissionChipLabel(options, inheritedMode)
      : permissionText;

  const line = (parts: (string | false | undefined)[]) =>
    parts.filter(Boolean).join(" · ");

  return {
    summary: line([
      modelLabel,
      supportsReasoning && reasoningShort,
      runs && compactPermissionLabel(runs),
    ]),
    description: line([
      modelLabel,
      supportsReasoning &&
        (reasoningShort ? `${reasoningText} reasoning` : reasoningText),
      permissionText,
    ]),
  };
}

/**
 * The composer's options. The profile leads, and the model, reasoning and
 * permission mode it sets collapse into a summary that expands for editing.
 * More options sets the sandbox.
 */
export function NewTaskOptions({
  newTask,
  state,
  project,
  worker,
}: NewTaskOptionsProps) {
  const busy = useSnapshot((snapshot) => snapshot.busy);

  const { control, getValues, setValue } = useFormContext<DelegateValues>();

  const values = useWatch({
    control,
    name: ["profile", "model", "reasoning_effort", "permission_mode"],
  });

  const [profile, model, reasoning, mode] = values;

  // A draft that already overrides the profile opens with its settings shown.
  // Reasoning stays blank until settings load.
  const [expanded, setExpanded] = useState(() => {
    const saved = profileValues(
      getValues("profile"),
      newTask.defaults,
      project.workers,
    );

    return (
      getValues("model") !== saved.model ||
      !["", saved.reasoning_effort].includes(getValues("reasoning_effort"))
    );
  });

  const [optionsRef] = useAutoList<HTMLDivElement>();
  const { statuses } = newTask;

  const loading =
    statuses.workers === "loading" || statuses.settings === "loading";

  // The model, reasoning and mode chips wait for the project's read.
  const settingsLoading = loading || project.pending;

  const disabled =
    busy || statuses.settings !== "ready" || statuses.workers !== "ready";

  const resolved = resolvedOptions(
    newTask,
    { workers: project.workers },
    worker,
    model,
  );

  const { modelExcluded, cap } = resolved;

  // Default returns the profile to the default provider, so it names that
  // provider's model.
  const defaultProvider =
    newTask.defaults?.task.provider ?? workerChoice(worker).provider;

  const fallback = resolvedOptions(
    newTask,
    { workers: project.workers },
    `${defaultProvider}:${profile}`,
    "",
  );

  const permission = useTaskPermission(
    worker,
    resolved.workerInfo,
    mode,
    setValue,
    newTask.defaults,
  );

  const capped = aboveEffortCap(reasoning, cap);

  // A saved model policy excludes shows as what will run. Sent blank, the
  // service falls back from it and says so in Chat.
  useEffect(() => {
    if (!modelExcluded) return;
    setValue("model", "");
    setValue("reasoning_effort", "default");
  }, [modelExcluded, setValue]);

  // A saved level above the managed cap would be sent as a choice, which fails.
  // Default still runs it, lowered by Claude Code.
  useEffect(() => {
    if (capped) setValue("reasoning_effort", "default");
  }, [capped, setValue]);

  return (
    <div
      ref={optionsRef}
      className="new-task-options"
      data-expanded={expanded}
      role="group"
      aria-label="Task options"
    >
      {!state.repository && (
        <ProjectChip
          projects={newTaskProjects(state)}
          added={newTask.addedProject}
          loading={
            statuses.projects === "loading" || statuses.context === "loading"
          }
          disabled={busy || statuses.projects !== "ready"}
        />
      )}
      <ProfileChip
        workers={state.workers}
        defaults={newTask.defaults}
        loading={loading && !profile}
        disabled={disabled}
      />
      {/* Direct children keep their own boxes for list motion and chip wrapping. */}
      {expanded && (
        <>
          <ModelChip
            workers={project.workers}
            inherited={
              fallback.model && modelName(fallback.models, fallback.model)
            }
            footer={resolved.modelsFooter}
            loading={settingsLoading}
            disabled={disabled}
          />
          <ReasoningChip
            supported={resolved.supported}
            inherited={resolved.reasoning}
            cap={resolved.cap}
            loading={settingsLoading}
            disabled={disabled}
          />
          <PermissionChip
            options={permission.options}
            loading={settingsLoading}
            disabled={disabled || Boolean(permission.requiredLabel)}
            tooltip={permission.requiredLabel}
          />
          {permission.blocked && (
            <span className="help warn">{permission.blocked}</span>
          )}
        </>
      )}
      <ProfileSettingsToggle
        controls={[
          "new-task-model",
          "new-task-reasoning",
          (permission.options || loading) && "new-task-permission",
        ]
          .filter(Boolean)
          .join(" ")}
        expanded={expanded}
        {...settingsSummary(resolved, project.workers, permission, [
          model,
          reasoning,
          permission.value,
        ])}
        loading={settingsLoading}
        onToggle={() => setExpanded(!expanded)}
      />
    </div>
  );
}
