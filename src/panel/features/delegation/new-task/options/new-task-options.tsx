import { useEffect, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import { providerMetadata } from "../../../../../core/shared/providers/metadata.ts";
import {
  aboveEffortCap,
  allowedPermissionMode,
  modelAllowed,
  MODELS_LIMITED,
  withBlockedOptions,
} from "../../../../../core/shared/providers/policy.ts";
import type { ModelChoice } from "../../../../../core/shared/providers/types.ts";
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
import {
  inheritedPermissionMode,
  withInheritedMode,
} from "../../inherited-permission.ts";
import { modelDefaults } from "../../model-defaults.ts";
import { compactPermissionLabel } from "../../permission-label.ts";
import { compactReasoningLabel } from "../../setting-labels.ts";
import { useProjectWorkers } from "../../use-project-workers.ts";
import { newTaskProjects, profileValues } from "../new-task-values.ts";
import { ModelChip, modelChipLabel } from "./model-chip.tsx";
import { PermissionChip, permissionChipLabel } from "./permission-chip.tsx";
import { ProfileChip } from "./profile-chip.tsx";
import { ProfileSettingsToggle } from "./profile-settings-toggle.tsx";
import { ProjectChip } from "./project-chip.tsx";
import { ReasoningChip, reasoningChipLabel } from "./reasoning-chip.tsx";

type NewTaskOptionsProps = {
  newTask: NewTaskState;
  state: DelegateFormState;
};

type ResolvedOptions = ReturnType<typeof resolvedOptions>;

/** Why the model list is shorter than usual, if it is. */
function modelsFooter(workerInfo: Worker | undefined) {
  if (workerInfo?.model_discovery_error) {
    return "Couldn't load the model list. Use More options to enter a model ID.";
  }

  return workerInfo?.policy?.available_models ? MODELS_LIMITED : undefined;
}

/**
 * The choices managed policy changes: locked modes, and a saved model it
 * excludes, which gives way to the runtime default.
 */
function policyOptions(
  provider: string,
  workerInfo: Worker | undefined,
  models: ModelChoice[],
  model: string | undefined,
  runtimeModel: string | undefined,
) {
  const policy = workerInfo?.policy;

  const permissions = providerMetadata(provider, workerInfo?.metadata)
    ?.nativePermissions?.options;

  const allowed = model && modelAllowed(policy, models, model);

  return {
    model: allowed ? model : runtimeModel,
    permissions: permissions && withBlockedOptions(permissions, policy),
  };
}

/** What the selected worker resolves to, once settings have loaded. */
function resolvedOptions(
  newTask: NewTaskState,
  state: Pick<Snapshot, "workers">,
  worker: string,
  model: string,
  mode: string,
) {
  const { provider } = workerChoice(worker);

  const resolved = newTask.defaults
    ? modelDefaults(newTask.defaults, state.workers, worker, model)
    : undefined;

  const { workerInfo, providerModel, runtimeModel } = resolved ?? {};
  const models = workerInfo?.models ?? [];
  const policy = workerInfo?.policy;

  const options = policyOptions(
    provider,
    workerInfo,
    models,
    providerModel,
    runtimeModel,
  );

  const inheritedMode = inheritedPermissionMode(
    worker,
    newTask.defaults,
    workerInfo,
  );

  return {
    models,
    modelExcluded: !modelAllowed(policy, models, model),
    allowedMode: allowedPermissionMode(policy, mode),
    reasoning: resolved?.providerReasoning,
    supported: resolved?.supported ?? [],
    cap: resolved?.cap,
    modelsFooter: modelsFooter(workerInfo),
    // The model and reasoning chips edit the profile's settings, so Default
    // clears them and inherits the provider's, or the runtime default.
    model: options.model,
    permissions: withInheritedMode(options.permissions, inheritedMode),
    inheritedMode,
  };
}

/**
 * The model, reasoning and permission in effect: abbreviated for the
 * summary (`Sonnet 5.5 · H · Ask`) and in full, as the chips read them, for
 * its label.
 */
function settingsSummary(
  resolved: ResolvedOptions,
  [model = "", reasoning = "default", permission = ""]: string[],
) {
  const modelLabel = modelChipLabel(resolved.models, model, resolved.model);
  const supportsReasoning = resolved.supported.length > 0;
  const reasoningShort = compactReasoningLabel(reasoning, resolved.reasoning);
  const reasoningText = reasoningChipLabel(reasoning, resolved.reasoning);
  const permissionText = permissionChipLabel(resolved.permissions, permission);

  // The summary names the mode an inherited choice runs.
  const runs =
    permission === "inherit" && resolved.inheritedMode
      ? permissionChipLabel(resolved.permissions, resolved.inheritedMode)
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
export function NewTaskOptions({ newTask, state }: NewTaskOptionsProps) {
  const busy = useSnapshot((snapshot) => snapshot.busy);

  const { control, getValues, setValue } = useFormContext<DelegateValues>();

  const values = useWatch({
    control,
    name: ["worker", "model", "reasoning_effort", "permission_mode"],
  });

  const [worker, model, reasoning, mode] = values;

  // A scoped panel targets its project. Models and policy follow the project.
  const chosenRepository = useWatch({ control, name: "repository" });
  const repository = state.repository ?? (chosenRepository || undefined);
  const project = useProjectWorkers(repository, state.workers);

  // A draft that already overrides the profile opens with its settings shown.
  // Reasoning stays blank until settings load.
  const [expanded, setExpanded] = useState(() => {
    const saved = profileValues(getValues("worker"), newTask.defaults);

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
    mode,
  );

  const { modelExcluded, allowedMode, cap } = resolved;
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

  // A restored draft or late policy can leave a blocked mode, which won't run.
  useEffect(() => {
    if (allowedMode !== mode) setValue("permission_mode", allowedMode);
  }, [allowedMode, mode, setValue]);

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
        loading={loading && !worker}
        disabled={disabled}
      />
      {/* Direct children keep their own boxes for list motion and chip wrapping. */}
      {expanded && (
        <>
          <ModelChip
            models={resolved.models}
            inherited={resolved.model}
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
            options={resolved.permissions}
            loading={settingsLoading}
            disabled={disabled}
          />
        </>
      )}
      <ProfileSettingsToggle
        controls={[
          "new-task-model",
          "new-task-reasoning",
          (resolved.permissions || loading) && "new-task-permission",
        ]
          .filter(Boolean)
          .join(" ")}
        expanded={expanded}
        {...settingsSummary(resolved, values.slice(1))}
        loading={settingsLoading}
        onToggle={() => setExpanded(!expanded)}
      />
    </div>
  );
}
