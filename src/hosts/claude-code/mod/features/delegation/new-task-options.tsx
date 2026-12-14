import {
  modelName,
  withEffortCap,
} from "../../../../../core/shared/providers/policy.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { isLoaded } from "../../../../../panel/features/attachments/draft-file.ts";
import {
  workerFor,
  workerProfiles,
} from "../../../../../panel/features/delegation/delegation.ts";
import { advancedDraft } from "../../../../../panel/features/delegation/new-task/new-task-values.ts";
import {
  modelOption,
  modelOptions,
} from "../../../../../panel/features/delegation/new-task/options/model-options.ts";
import { chooseProfileSetting } from "../../../../../panel/features/delegation/new-task/options/profile-choice.ts";
import { resolvedOptions } from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help, Warning } from "../../ui/feedback.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { Section } from "../../ui/section.tsx";
import { view } from "../../ui/view.ts";
import { CheckoutChoice } from "./checkout-choice.tsx";
import type { NewTaskDraft } from "./new-task-draft.ts";
import { workspaceSummary } from "./task-summary.ts";

type NewTaskOptionsProps = { newTask: NewTaskState; draft: NewTaskDraft };

/** Chooses among the checkouts in scope. */
function ProjectChoice({ newTask, draft }: NewTaskOptionsProps) {
  const { controller, state } = view();
  const projects = draft.choices;

  // The panel's own checkout, when it is the only one, can't change.
  if (
    state.repository &&
    projects.length === 1 &&
    !projects[0]?.project &&
    draft.values.repository
  ) {
    return (
      <Labeled label="Project">
        <Text dimColor>{workspaceSummary(draft.values).label}</Text>
      </Labeled>
    );
  }

  const { statuses } = newTask;

  return (
    <CheckoutChoice
      scope="new-task"
      id="new-task-project"
      projects={projects}
      value={draft.values.repository}
      loading={
        statuses.projects === "loading" || statuses.context === "loading"
      }
      disabled={state.busy || statuses.projects !== "ready"}
      onSelect={(repository) => draft.update({ repository })}
    >
      {!state.repository && (
        <Action
          id="new-task-add-project"
          label="Add…"
          disabled={state.busy}
          onPress={() => controller.projects.add(true)}
        />
      )}
    </CheckoutChoice>
  );
}

/** Chooses the model, reasoning and permission mode the profile sets. */
function ProfileSettings({ newTask, draft }: NewTaskOptionsProps) {
  const { controller, state } = view();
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
    draft.feedback.set();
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

    if (failure) draft.feedback.set(failure);
  };

  return (
    <Box flexDirection="column" gap="xs">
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
      {permission.blocked && <Warning>{permission.blocked}</Warning>}
      {options.modelsFooter && <Help>{options.modelsFooter}</Help>}
    </Box>
  );
}

type TaskOptionsProps = NewTaskOptionsProps & { onDone: () => unknown };

/**
 * The composer's project and worker settings, with a way on to the Advanced
 * form for the rest. Choices apply as they're made.
 */
export function NewTaskOptions({ onDone, ...props }: TaskOptionsProps) {
  const { controller, state } = view();
  const { newTask, draft } = props;
  const { statuses } = newTask;
  const { id, values } = draft;
  const { files = [] } = controller.session.get("newTask", id);

  const advanced = () => {
    // The files go with the draft, replacing any an earlier form left.
    controller.session.update("delegate", id, { files, fileErrors: undefined });

    return controller.delegate(
      advancedDraft(
        values,
        statuses.settings === "ready" && statuses.workers === "ready",
      ),
    );
  };

  return (
    <Page
      title="Task options"
      subtitle={[
        values.repository && workspaceSummary(values).label,
        state.conversation ? "This conversation" : undefined,
      ]
        .filter(Boolean)
        .join(" · ")}
      backLabel="New task"
      backDisabled={state.busy}
      onBack={onDone}
      footer={
        <Actions>
          <Action
            id="new-task-options-done"
            label="Done"
            primary
            onPress={onDone}
          />
        </Actions>
      }
    >
      <Section title="Workspace">
        <ProjectChoice {...props} />
      </Section>
      <Section title="Worker">
        <Box flexDirection="column" gap="xs">
          <Choice
            id="new-task-profile"
            label="Profile"
            value={values.profile}
            loading={
              (statuses.workers === "loading" ||
                statuses.settings === "loading") &&
              !values.profile
            }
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
          <ProfileSettings {...props} />
          {draft.feedback.error && <Failure>{draft.feedback.error}</Failure>}
        </Box>
      </Section>
      <NavRow
        id="new-task-advanced"
        label="Advanced task"
        subtitle="Checkout, revision, permissions and limits"
        disabled={state.busy || !files.every(isLoaded)}
        onPress={advanced}
      />
    </Page>
  );
}
