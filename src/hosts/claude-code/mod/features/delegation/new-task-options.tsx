import {
  modelName,
  withEffortCap,
} from "../../../../../core/shared/providers/policy.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import {
  workerFor,
  workerProfiles,
} from "../../../../../panel/features/delegation/delegation.ts";
import { newTaskProjects } from "../../../../../panel/features/delegation/new-task/new-task-values.ts";
import {
  modelOption,
  modelOptions,
} from "../../../../../panel/features/delegation/new-task/options/model-options.ts";
import { chooseProfileSetting } from "../../../../../panel/features/delegation/new-task/options/profile-choice.ts";
import {
  resolvedOptions,
  settingsSummary,
} from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import {
  projectDisplayName,
  projectPathLabel,
} from "../../../../../panel/features/projects/selectors.ts";
import { Action } from "../../ui/action.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import type { NewTaskDraft } from "./new-task-draft.ts";

export const NEW_TASK_ERROR = "new-task:error";

type NewTaskOptionsProps = { newTask: NewTaskState; draft: NewTaskDraft };

/** Chooses the project, when the panel isn't scoped to one, or adds one. */
function ProjectChoice({ newTask, draft }: NewTaskOptionsProps) {
  const { controller, state } = view();
  if (state.repository) return null;
  const { statuses } = newTask;
  const projects = newTaskProjects(state);

  const chosen = projects.find(
    ({ repository }) => repository === draft.values.repository,
  );

  return (
    <Box columnGap={2} flexWrap="wrap">
      <Choice
        id="new-task-project"
        label="Project"
        value={draft.values.repository}
        loading={
          statuses.projects === "loading" || statuses.context === "loading"
        }
        disabled={state.busy || statuses.projects !== "ready"}
        options={[
          ...(chosen ? [] : [{ value: "", label: "Choose project" }]),
          ...projects.map((project) => ({
            value: project.repository,
            label: projectDisplayName(project),
          })),
        ]}
        onSelect={(repository) => draft.update({ repository })}
      />
      {chosen && <Text dimColor>{projectPathLabel(chosen)}</Text>}
      <Action
        id="new-task-add-project"
        label="Add project…"
        quiet
        disabled={state.busy}
        onPress={() => controller.projects.add(true)}
      />
    </Box>
  );
}

/** Chooses the model, reasoning and permission mode the profile sets. */
function ProfileSettings({ newTask, draft }: NewTaskOptionsProps) {
  const { controller, local, state } = view();
  const { values, worker, project, options, permission, update } = draft;
  const { statuses, defaults } = newTask;
  const models = modelOptions(project.workers);

  const loading =
    statuses.workers === "loading" ||
    statuses.settings === "loading" ||
    project.pending;

  const disabled =
    state.busy || statuses.settings !== "ready" || statuses.workers !== "ready";

  // Default returns the profile to the default provider, so it names that
  // provider's model.
  const fallback = resolvedOptions(
    newTask,
    project.workers,
    workerFor(
      defaults?.task.provider ?? worker.provider,
      values.profile,
      project.workers,
    ),
    "",
  );

  const inherited =
    fallback.model && modelName(fallback.models, fallback.model);

  const custom =
    values.model && !models.some(({ value }) => value === values.model);

  const choose = async (
    name: "model" | "reasoning_effort",
    value: string,
    label?: string,
  ) => {
    local.hold(NEW_TASK_ERROR, undefined);
    let current = {
      profile: values.profile,
      model: values.model,
      reasoning_effort: values.reasoning_effort,
    };

    const failure = await chooseProfileSetting(
      controller,
      {
        read: () => ({
          ...current,
          ...controller.session.get("newTask", draft.id).draft,
        }),
        write(next) {
          current = { ...current, ...next };
          update(next);
        },
      },
      { name, value, ...(label ? { label } : {}) },
    );

    if (failure) local.set(NEW_TASK_ERROR, failure);
  };

  return (
    <Box flexDirection="column">
      <Choice
        id="new-task-model"
        label="Model"
        value={values.model}
        loading={loading}
        disabled={disabled}
        options={[
          {
            value: "",
            label: inherited ? `Default (${inherited})` : "Default",
          },
          ...models.map(({ value, label, group }) => ({
            value,
            label: `${group} · ${label}`,
          })),
          ...(custom
            ? [modelOption(values.model, draft.model, project.workers)]
            : []),
        ]}
        onSelect={(value) =>
          void choose(
            "model",
            value,
            models.find((option) => option.value === value)?.chipLabel,
          )
        }
      />
      {options.supported.length > 0 ? (
        <Choice
          id="new-task-reasoning"
          label="Reasoning"
          value={values.reasoning_effort}
          loading={loading}
          disabled={disabled}
          options={[
            {
              value: "default",
              label: options.reasoning
                ? `Default (${options.reasoning})`
                : "Default",
            },
            ...withEffortCap(
              options.supported.map((level) => ({
                value: level,
                label: titleCase(level),
              })),
              options.cap,
            ),
          ]}
          onSelect={(value) => void choose("reasoning_effort", value)}
        />
      ) : (
        <Help>This model has no reasoning options.</Help>
      )}
      {permission.options && (
        <Choice
          id="new-task-permission"
          label="Permission mode"
          value={permission.value}
          loading={loading}
          disabled={disabled || Boolean(permission.requiredLabel)}
          options={permission.options}
          onSelect={(mode) => update({ permission_mode: mode })}
        />
      )}
      {permission.blocked && <Text color="warning">{permission.blocked}</Text>}
      {options.modelsFooter && <Help>{options.modelsFooter}</Help>}
    </Box>
  );
}

/** The composer's options, with the profile's own settings folded away. */
export function NewTaskOptions(props: NewTaskOptionsProps) {
  const { state } = view();
  const { newTask, draft } = props;
  const { statuses } = newTask;
  const { values, project, options, permission } = draft;

  const loading =
    statuses.workers === "loading" || statuses.settings === "loading";

  const { summary } = settingsSummary(options, project.workers, permission, [
    values.model,
    values.reasoning_effort,
    permission.value,
  ]);

  return (
    <Box flexDirection="column">
      <ProjectChoice {...props} />
      <Choice
        id="new-task-profile"
        label="Profile"
        value={values.profile}
        loading={loading && !values.profile}
        disabled={
          state.busy ||
          statuses.settings !== "ready" ||
          statuses.workers !== "ready"
        }
        options={workerProfiles(state.workers).map((profile) => ({
          value: profile,
          label: titleCase(profile),
        }))}
        onSelect={draft.chooseProfile}
      />
      <Disclosure
        id="new-task-settings"
        title={loading || project.pending ? "Loading settings…" : summary}
        content={() => <ProfileSettings {...props} />}
      />
    </Box>
  );
}
