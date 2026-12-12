import { useEffect, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import {
  aboveEffortCap,
  modelName,
} from "../../../../../core/shared/providers/policy.ts";
import { useSnapshot } from "../../../../app/state/controller-context.tsx";
import type { NewTaskState, Project } from "../../../../app/state/types.ts";
import { useAutoList } from "../../../../shared/components/motion/auto-list.ts";
import type { DelegateFormState } from "../../delegate-initial-values.ts";
import type { DelegateValues } from "../../delegate-values.ts";
import { workerFor, type TaskWorker } from "../../delegation.ts";
import type { useProjectWorkers } from "../../use-project-workers.ts";
import { useTaskPermission } from "../../use-task-permission.ts";
import { profileValues } from "../new-task-values.ts";
import { ModelChip } from "./model-chip.tsx";
import { PermissionChip } from "./permission-chip.tsx";
import { ProfileChip } from "./profile-chip.tsx";
import { ProfileSettingsToggle } from "./profile-settings-toggle.tsx";
import { ProjectChip } from "./project-chip.tsx";
import { ReasoningChip } from "./reasoning-chip.tsx";
import { resolvedOptions, settingsSummary } from "./resolved-options.ts";

type NewTaskOptionsProps = {
  newTask: NewTaskState;
  state: DelegateFormState;
  choices: Project[];
  repository: string;
  project: ReturnType<typeof useProjectWorkers>;
  worker: TaskWorker;
};

/**
 * The composer's options. The profile leads, and the model, reasoning and
 * permission mode it sets collapse into a summary that expands for editing.
 * More options sets the sandbox.
 */
export function NewTaskOptions({
  newTask,
  state,
  choices,
  repository,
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

  const resolved = resolvedOptions(newTask, project.workers, worker, model);

  const { modelExcluded, cap } = resolved;

  // Default returns the profile to the default provider, so it names that
  // provider's model.
  const defaultProvider = newTask.defaults?.task.provider ?? worker.provider;

  const fallback = resolvedOptions(
    newTask,
    project.workers,
    workerFor(defaultProvider, profile, project.workers),
    "",
  );

  const permission = useTaskPermission(
    worker,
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
      {(!state.repository ||
        state.project ||
        choices.length > 1 ||
        repository !== state.repository) && (
        <ProjectChip
          projects={choices}
          scoped={!!state.repository}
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
