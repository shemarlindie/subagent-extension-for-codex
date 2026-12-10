import type {
  FolderDecision,
  TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { readOnlyRole } from "../../../../../core/shared/tasks/model.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import type { DelegateDialog } from "../../../../../panel/app/state/types.ts";
import {
  validateAmount,
  validateCostMode,
} from "../../../../../panel/features/delegation/budget-limits.ts";
import {
  delegateReadsReady,
  readFailure,
} from "../../../../../panel/features/delegation/delegate-reads.ts";
import {
  taskProjects,
  taskWorkerStatus,
  workerProfiles,
} from "../../../../../panel/features/delegation/delegation.ts";
import {
  modelDefaults,
  validateModel,
  validateReasoning,
} from "../../../../../panel/features/delegation/model-defaults.ts";
import {
  projectDisplayName,
  projectPathLabel,
} from "../../../../../panel/features/projects/selectors.ts";
import { Action } from "../../ui/action.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { FolderTrustPrompt } from "../projects/folder-trust-prompt.tsx";
import { BudgetFields } from "./budget-fields.tsx";
import { delegateDraft, type DelegateDraft } from "./delegate-draft.ts";
import { ModelFields } from "./model-fields.tsx";
import { WorkspaceNote } from "./new-task-page.tsx";
import { PermissionFields } from "./permission-fields.tsx";

const TRUST = "dialog:trust";
const ERROR = "dialog:error";

export type DelegateFieldProps = {
  dialog: DelegateDialog;
  draft: DelegateDraft;
};

/** Chooses a listed project, types a path under a parent, or picks a folder. */
function ProjectFields({ dialog, draft }: DelegateFieldProps) {
  const { controller, state } = view();
  const { statuses, errors } = dialog;
  const { values, update } = draft;
  const { repository } = values;
  const projects = taskProjects(state).filter((p) => p.kind === "repository");
  const chosen = projects.find((p) => p.repository === repository);
  const allowParent = state.projects.some(({ kind }) => kind === "parent");

  const loading =
    statuses.projects === "loading" || statuses.context === "loading";

  const disabled = state.busy || statuses.projects !== "ready";

  const browse = async () => {
    const picked = await controller.projects.browseForTask();
    if (picked) update({ repository: picked });
  };

  return (
    <Box flexDirection="column">
      <Box columnGap={2} flexWrap="wrap">
        <Choice
          id="delegate-project"
          label="Project"
          value={chosen ? repository : ""}
          loading={loading}
          disabled={disabled}
          options={[
            ...(chosen ? [] : [{ value: "", label: "Choose a project" }]),
            ...projects.map((project) => ({
              value: project.repository,
              label: projectDisplayName(project),
            })),
          ]}
          onSelect={(value) => update({ repository: value })}
        />
        <Action
          id="delegate-browse"
          label="Browse…"
          quiet
          disabled={state.busy || !delegateReadsReady(dialog)}
          onPress={browse}
        />
      </Box>
      {chosen && (
        <Help>
          {projectPathLabel(chosen)}
          {chosen.pending ? " · Chat project, added when the task starts" : ""}
        </Help>
      )}
      {allowParent && !disabled && (
        <Box flexDirection="column">
          <Field
            id="delegate-repository"
            label="Path"
            placeholder="/absolute/path/to/repository"
            value={repository}
            onInput={(value) => update({ repository: value })}
          />
          <Help>
            Use a registered Git root or a Git repository inside an approved
            parent.
          </Help>
        </Box>
      )}
      {errors?.projects && <Text color="error">{errors.projects}</Text>}
      {errors?.context && (
        <Text color="error">
          Project context could not be resolved: {errors.context}
        </Text>
      )}
      {!loading && !projects.length && !allowParent && (
        <Help>Add a project before starting a task.</Help>
      )}
    </Box>
  );
}

/** Where the task works, and the commit an isolated worktree starts from. */
function WorkspaceFields({ dialog, draft }: DelegateFieldProps) {
  const { values, inPlace, update, defaults, git, worker } = draft;
  const { statuses } = dialog;

  return (
    <Box flexDirection="column">
      <Choice
        id="delegate-workspace"
        label="Workspace"
        value={values.workspace_strategy}
        loading={statuses.settings === "loading" && !values.workspace_strategy}
        disabled={statuses.settings !== "ready"}
        options={
          inPlace
            ? [
                {
                  value: "current_repo",
                  label: "Project folder (edits apply directly)",
                },
              ]
            : [
                { value: "worktree", label: "Isolated worktree" },
                {
                  value: "current_repo",
                  label: "Project folder (uncommitted changes)",
                },
              ]
        }
        onSelect={(value) =>
          update({
            workspace_strategy: value === "worktree" ? value : "current_repo",
          })
        }
      />
      {values.workspace_strategy === "worktree" && (
        <Field
          id="delegate-revision"
          label="Revision"
          value={values.revision}
          onInput={(revision) => update({ revision })}
        />
      )}
      <WorkspaceNote
        git={git}
        savedStrategy={defaults.task.workspace_strategy}
        readOnly={readOnlyRole(worker.profile)}
      />
    </Box>
  );
}

/** The first reason the form can't start, if any. */
function invalidReason({ values, worker, project, defaults }: DelegateDraft) {
  const { info } = worker;

  const checks = [
    Boolean(values.repository.trim()) ||
      "Choose a project before starting a task.",
    Boolean(values.description.trim()) || "Describe the task.",
    values.workspace_strategy !== "worktree" ||
      Boolean(values.revision.trim()) ||
      "Enter a revision.",
    validateModel(values.model, info?.models ?? [], info?.policy),
    validateReasoning(
      values.reasoning_effort,
      modelDefaults(defaults, project.workers, worker, values.model),
    ),
    validateCostMode(values.costMode, info),
    validateAmount("Runtime limit", values.runtimeMode, values.runtime),
    validateAmount("Cost budget", values.costMode, values.cost),
  ];

  return checks.find((check) => typeof check === "string");
}

/** Starts a task with every option. */
export function DelegateForm({ dialog }: { dialog: DelegateDialog }) {
  const { controller, state, local } = view();
  const draft = delegateDraft(dialog);
  const { filesId, values, worker, project, update } = draft;
  const { statuses, errors } = dialog;
  const { files = [] } = controller.session.get("delegate", filesId);
  const { ready, info } = taskWorkerStatus(state.workers, worker);
  const profiles = workerProfiles(state.workers);
  const prompt = local.get<TrustPrompt | undefined>(TRUST, undefined);
  const error = local.get<string | undefined>(ERROR, undefined);

  const canSubmit =
    ready &&
    delegateReadsReady(dialog) &&
    !project.pending &&
    files.every(({ upload }) => upload);

  const start = async (decision?: FolderDecision) => {
    const reason = invalidReason(draft);
    local.set(ERROR, reason);
    if (reason) return;

    const finished = await controller.submit(async () => {
      const result = await controller.newTasks.requestTask(
        values,
        worker.provider,
        files,
        decision,
        project.workers,
      );

      if (!("folder_trust" in result)) return result;
      local.set(TRUST, result);

      return false;
    }, true);

    if (!finished) local.set(TRUST, undefined);
  };

  return (
    <Box flexDirection="column" gap={1}>
      {Object.values(statuses).includes("error") && (
        <Box columnGap={2}>
          <Text color="error">{readFailure(errors)}</Text>
          <Action
            id="delegate-retry"
            label="Retry loading"
            onPress={() => controller.newTasks.retry(dialog.request)}
          />
        </Box>
      )}
      <ProjectFields dialog={dialog} draft={draft} />
      <Box flexDirection="column">
        <Field
          id="delegate-description"
          label="Description"
          placeholder="Review the authentication boundary. Cite findings with file paths and suggest next steps."
          rows={6}
          autoFocus
          value={values.description}
          onInput={(description) => update({ description })}
        />
        <DraftFiles scope="delegate" id={filesId} />
        <AttachButton scope="delegate" id={filesId} />
      </Box>
      <WorkspaceFields dialog={dialog} draft={draft} />
      <Box flexDirection="column">
        <Choice
          id="delegate-profile"
          label="Profile"
          value={values.profile}
          loading={statuses.workers === "loading" && !values.profile}
          disabled={
            statuses.workers !== "ready" || statuses.settings !== "ready"
          }
          options={profiles.map((profile) => ({
            value: profile,
            label: titleCase(profile),
          }))}
          onSelect={(profile) => update({ profile })}
        />
        {errors?.workers && <Text color="error">{errors.workers}</Text>}
        {statuses.workers === "ready" && !profiles.length && (
          <Text color="error">
            No workers are available. Check service configuration in Claude
            Code.
          </Text>
        )}
        {info?.readiness?.ready === false && (
          <Text color="error">{info.readiness.message}</Text>
        )}
      </Box>
      <ModelFields dialog={dialog} draft={draft} />
      <PermissionFields dialog={dialog} draft={draft} />
      <BudgetFields dialog={dialog} draft={draft} />
      {prompt && (
        <FolderTrustPrompt
          prompt={prompt}
          onChoose={start}
          onCancel={() => local.set(TRUST, undefined)}
        />
      )}
      {error && <Text color="error">{error}</Text>}
      <FormFooter
        label="Start task"
        disabled={!canSubmit}
        onSubmit={() => start()}
      />
    </Box>
  );
}
