import type { FolderDecision } from "../../../../../core/shared/projects/folder-trust.ts";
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
import { workspaceOptions } from "../../../../../panel/features/delegation/delegate-values.ts";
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
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { Section } from "../../ui/section.tsx";
import { Stacked } from "../../ui/stacked.tsx";
import { Tabs } from "../../ui/tabs.tsx";
import { view } from "../../ui/view.ts";
import { BudgetFields } from "./budget-fields.tsx";
import { CheckoutChoice } from "./checkout-choice.tsx";
import { delegateDraft, type DelegateDraft } from "./delegate-draft.ts";
import { ReviewStep } from "./delegate-review.tsx";
import { TrustReview, TrustStartActions } from "./folder-trust-review.tsx";
import { ModelFields } from "./model-fields.tsx";
import { WorkspaceNote } from "./new-task-page.tsx";
import { PermissionFields } from "./permission-fields.tsx";
import { startFeedback } from "./start-feedback.ts";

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

  const allowParent = state.projects.some(({ kind }) => kind === "parent");

  const loading =
    statuses.projects === "loading" || statuses.context === "loading";

  const disabled = state.busy || statuses.projects !== "ready";

  const browse = async () => {
    const picked = await controller.projects.browseForTask();
    if (picked) update({ repository: picked });
  };

  return (
    <Box flexDirection="column" gap="xs">
      <CheckoutChoice
        scope="dialog"
        id="delegate-project"
        projects={projects}
        value={repository}
        loading={loading}
        disabled={disabled}
        onSelect={(value) => update({ repository: value })}
      >
        <Action
          id="delegate-browse"
          label="Browse…"
          disabled={state.busy || !delegateReadsReady(dialog)}
          onPress={browse}
        />
      </CheckoutChoice>
      {allowParent && !disabled && (
        <Stacked
          label="Path"
          help="A registered Git root or a Git repository inside an approved parent."
        >
          <Field
            id="delegate-repository"
            placeholder="/absolute/path/to/repository"
            value={repository}
            rows={2}
            onInput={(value) => update({ repository: value })}
          />
        </Stacked>
      )}
      {errors?.projects && <Failure>{errors.projects}</Failure>}
      {errors?.context && (
        <Failure>
          Project context could not be resolved: {errors.context}
        </Failure>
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
    <Box flexDirection="column" gap="xs">
      <Choice
        id="delegate-workspace"
        label="Workspace"
        value={values.workspace_strategy}
        loading={statuses.settings === "loading" && !values.workspace_strategy}
        disabled={statuses.settings !== "ready"}
        options={workspaceOptions(inPlace)}
        onSelect={(value) =>
          update({
            workspace_strategy: value === "worktree" ? value : "current_repo",
          })
        }
      />
      {values.workspace_strategy === "worktree" && (
        <Labeled label="Revision" help="The commit the worktree starts from.">
          <Field
            id="delegate-revision"
            placeholder="HEAD"
            value={values.revision}
            onInput={(revision) => update({ revision })}
          />
        </Labeled>
      )}
      <WorkspaceNote
        git={git}
        savedStrategy={defaults.task.workspace_strategy}
        readOnly={readOnlyRole(worker.profile)}
      />
    </Box>
  );
}

/** The form's steps, in order, then the trust review a start can need. */
const STEPS = [
  { id: "setup", label: "Setup" },
  { id: "permissions", label: "Permissions" },
  { id: "limits", label: "Limits" },
  { id: "review", label: "Review" },
] as const;

type Step = (typeof STEPS)[number]["id"] | "trust";

/** The step the form shows. A closed dialog forgets it. */
const STEP = "dialog:step";

/** The first reason the form can't start, if any, and the step that fixes it. */
function invalidReason({ values, worker, project, defaults }: DelegateDraft) {
  const { info } = worker;

  const checks: [Step, true | string | undefined][] = [
    [
      "setup",
      Boolean(values.repository.trim()) ||
        "Choose a project before starting a task.",
    ],
    [
      "setup",
      values.workspace_strategy !== "worktree" ||
        Boolean(values.revision.trim()) ||
        "Enter a revision.",
    ],
    ["setup", validateModel(values.model, info?.models ?? [], info?.policy)],
    [
      "setup",
      validateReasoning(
        values.reasoning_effort,
        modelDefaults(defaults, project.workers, worker, values.model),
      ),
    ],
    ["limits", validateCostMode(values.costMode, info)],
    [
      "limits",
      validateAmount("Runtime limit", values.runtimeMode, values.runtime),
    ],
    ["limits", validateAmount("Cost budget", values.costMode, values.cost)],
    ["review", Boolean(values.description.trim()) || "Describe the task."],
  ];

  for (const [step, check] of checks) {
    if (typeof check === "string") return { step, message: check };
  }

  return undefined;
}

/** The checkout, the worker and its model. */
function SetupStep({ dialog, draft }: DelegateFieldProps) {
  const { state } = view();
  const { values, worker, update } = draft;
  const { statuses, errors } = dialog;
  const { info } = taskWorkerStatus(state.workers, worker);
  const profiles = workerProfiles(state.workers);

  return (
    <Box flexDirection="column" gap="lg">
      <Section title="Workspace">
        <ProjectFields dialog={dialog} draft={draft} />
        <WorkspaceFields dialog={dialog} draft={draft} />
      </Section>
      <Section title="Worker">
        <Box flexDirection="column" gap="xs">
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
          {errors?.workers && <Failure>{errors.workers}</Failure>}
          {statuses.workers === "ready" && !profiles.length && (
            <Failure>
              No workers are available. Check service configuration in Claude
              Code.
            </Failure>
          )}
          {info?.readiness?.ready === false && (
            <Failure>{info.readiness.message}</Failure>
          )}
          <ModelFields dialog={dialog} draft={draft} />
        </Box>
      </Section>
    </Box>
  );
}

/** Back to the previous step, or Cancel on the first, then on to the next. */
function StepActions({ step, go }: { step: number; go: (step: Step) => void }) {
  const { controller, state } = view();
  const previous = STEPS[step - 1];
  const next = STEPS[step + 1];

  return (
    <Actions>
      <Action
        id="delegate-previous"
        label={previous?.label ?? "Cancel"}
        quiet
        disabled={state.busy}
        onPress={() => (previous ? go(previous.id) : controller.dismiss())}
      />
      {next && (
        <Action
          id="delegate-next"
          label={next.id === "review" ? "Review task" : "Next"}
          primary
          onPress={() => go(next.id)}
        />
      )}
    </Actions>
  );
}

/** Starts a task with every option, one step at a time. */
export function DelegateForm({ dialog }: { dialog: DelegateDialog }) {
  const { controller, state, local } = view();
  const draft = delegateDraft(dialog);
  const { values, worker, project } = draft;
  const { statuses, errors } = dialog;
  const { ready } = taskWorkerStatus(state.workers, worker);

  const { prompt, error, set } = startFeedback(
    local,
    "dialog",
    dialog.request,
    values.repository,
    worker.provider,
  );

  const current = local.get<Step>(STEP, "setup");
  // A finished or cancelled trust review returns to the review.
  const step = current === "trust" && !prompt ? "review" : current;
  const go = (next: Step) => local.navigate(STEP, next);
  const canSubmit = ready && delegateReadsReady(dialog) && !project.pending;

  const start = async (decision?: FolderDecision) => {
    const reason = invalidReason(draft);
    set(reason?.message);

    if (reason) {
      if (reason.step !== step) go(reason.step);

      return;
    }

    await controller.submit(async () => {
      const result = await controller.newTasks.requestTask(
        values,
        worker.provider,
        "delegate",
        decision,
        project.workers,
      );

      if (!("folder_trust" in result)) return result;
      set(result);

      return false;
    }, true);
  };

  if (step === "trust" && prompt) {
    return (
      <Box flexDirection="column" gap="lg">
        <TrustReview prompt={prompt} />
        {state.formError && <Failure>{state.formError}</Failure>}
        <TrustStartActions
          prompt={prompt}
          onChoose={start}
          onCancel={() => {
            set();
            go("review");
          }}
        />
      </Box>
    );
  }

  const fields = { dialog, draft };
  const index = STEPS.findIndex(({ id }) => id === step);

  return (
    <Box flexDirection="column" gap="lg">
      <Tabs
        id="delegate-steps"
        tabs={[...STEPS]}
        current={STEPS[index]?.id ?? "setup"}
        onSelect={go}
      />
      {Object.values(statuses).includes("error") && (
        <Box columnGap="sm" alignItems="center">
          <Failure>{readFailure(errors)}</Failure>
          <Action
            id="delegate-retry"
            label="Retry loading"
            onPress={() => controller.newTasks.retry(dialog.request)}
          />
        </Box>
      )}
      {step === "setup" && <SetupStep {...fields} />}
      {step === "permissions" && <PermissionFields {...fields} />}
      {step === "limits" && <BudgetFields {...fields} />}
      {step === "review" && <ReviewStep {...fields} prompt={prompt} go={go} />}
      {error && <Failure>{error}</Failure>}
      {step === "review" ? (
        <FormFooter
          label="Start task"
          disabled={!canSubmit}
          onSubmit={() => start()}
        />
      ) : (
        <StepActions step={index} go={go} />
      )}
    </Box>
  );
}
