import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import { useWatch } from "react-hook-form";

import type {
  FolderDecision,
  TrustPrompt,
} from "../../../core/shared/projects/folder-trust.ts";
import { readOnlyRole } from "../../../core/shared/tasks/model.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { useSessionState } from "../../app/state/session/use-session-state.ts";
import type { DelegateDialog } from "../../app/state/types.ts";
import { Button } from "../../shared/components/button/button.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { FormFooter } from "../../shared/forms/form-footer.tsx";
import { usePersistedDialogForm } from "../../shared/forms/use-persisted-dialog-form.ts";
import { hasPendingFiles } from "../attachments/draft-file.ts";
import { FolderTrustDialog } from "../projects/folder-trust-dialog.tsx";
import { runsInPlace } from "../projects/selectors.ts";
import {
  DELEGATE_FORM_FIELDS,
  delegateInitialValues,
  delegateTarget,
  formDefaults,
} from "./delegate-initial-values.ts";
import { delegateReadsReady } from "./delegate-reads.ts";
import type { DelegateValues } from "./delegate-values.ts";
import {
  advancedWorker,
  projectGit,
  taskProjects,
  taskWorkerStatus,
  THREAD_TASK_NOTE,
} from "./delegation.ts";
import { ApprovalField } from "./fields/approval-field.tsx";
import { BudgetFields } from "./fields/budget-fields.tsx";
import { DescriptionField } from "./fields/description-field.tsx";
import { ModelFields } from "./fields/model-fields.tsx";
import { ProfileField } from "./fields/profile-field.tsx";
import { ProjectField } from "./fields/project-field.tsx";
import { RevisionField } from "./fields/revision-field.tsx";
import { WorkspaceField } from "./fields/workspace-field.tsx";
import { WorkspaceNoteView } from "./fields/workspace-note-view.tsx";
import { newTaskSessionId } from "./new-task/new-task-values.ts";
import { useAsyncDefaults, useTaskWorker } from "./use-async-defaults.ts";
import { useProjectWorkers } from "./use-project-workers.ts";
import { workspaceNote } from "./workspace-note.ts";

interface DelegateFormProps {
  dialog: DelegateDialog;
}

function DelegateForm({ dialog }: DelegateFormProps) {
  const controller = useController();

  const scope = useSnapshot(DELEGATE_FORM_FIELDS);

  const { busy, conversation } = useSnapshot(["busy", "conversation"]);
  const filesId = newTaskSessionId(conversation);

  // The files last as long as the form, as its draft does.
  useEffect(
    () => () => controller.session.remove("delegate", filesId),
    [controller, filesId],
  );

  const [filesPending] = useSessionState("delegate", filesId, (state) =>
    hasPendingFiles(state.files),
  );

  const { statuses, errors } = dialog;
  const loading = !delegateReadsReady(dialog);
  const defaults = formDefaults(dialog);

  const persistedDraft = useRef(controller.dialogs.draft("delegate") ?? {});

  const { repository: resolvedRepository, revision: resolvedRevision } =
    delegateTarget(dialog, scope);

  const initialValues = delegateInitialValues({
    dialog,
    scope,
    draft: persistedDraft.current,
  });

  const form = usePersistedDialogForm<DelegateValues>(
    "delegate",
    initialValues,
  );

  useAsyncDefaults(form, initialValues, persistedDraft.current);

  const repository = useWatch({ control: form.control, name: "repository" });

  const previous = useRef(repository);

  // Models and policy follow a listed project or the panel's own folder. A
  // path being typed reads nothing until it matches one.
  const listed =
    repository === scope.repository ||
    scope.projects.some((project) => project.repository === repository);

  const project = useProjectWorkers(
    listed ? repository : undefined,
    scope.workers,
  );

  const retryCatalog = useCallback(
    () => controller.projectWorkerReads.load(listed ? repository : "", true),
    [controller, listed, repository],
  );

  const selectedWorker = useTaskWorker(
    form,
    defaults,
    project.workers,
    persistedDraft.current,
    advancedWorker,
  );

  const { ready, info } = taskWorkerStatus(scope.workers, selectedWorker);

  const canSubmit =
    ready &&
    !loading &&
    !project.pending &&
    !filesPending &&
    Boolean(repository.trim());

  const [prompt, setPrompt] = useState<TrustPrompt>();

  const submit = (
    decision?: FolderDecision,
    event?: SubmitEvent<HTMLFormElement>,
  ) =>
    form.handleSubmit(async (values) => {
      const finished = await controller.submit(async () => {
        const { files } = controller.session.get("delegate", filesId);

        const result = await controller.newTasks.requestTask(
          values,
          selectedWorker.provider,
          files,
          decision,
          project.workers,
        );

        if ("folder_trust" in result) {
          setPrompt(result);

          return false;
        }

        return result;
      }, true);

      if (!finished) setPrompt(undefined);
    })(event);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    if (!canSubmit) {
      event.preventDefault();

      return;
    }

    void submit(undefined, event);
  }

  // Project changes reset only project-bound defaults, preserving the task draft.
  useEffect(() => {
    if (repository !== previous.current) {
      form.setValue(
        "revision",
        repository === resolvedRepository ? resolvedRevision : "HEAD",
      );

      previous.current = repository;
    }
  }, [repository, form, resolvedRepository, resolvedRevision]);

  const strategy = useWatch({
    control: form.control,
    name: "workspace_strategy",
  });

  useEffect(() => {
    if (strategy === "current_repo") form.setValue("revision", "HEAD");
  }, [strategy, repository, form]);

  // Fields are memoized, so this form's renders reach only the fields whose
  // props change. They take the form as a prop, since the form context would
  // render them on every form state change, such as the form becoming ready.
  const browse = useCallback(
    () =>
      controller.run(async () => {
        const repository = await controller.projects.browseForTask();

        // Keep selection in this draft; changing panel scope would discard it.
        if (repository) {
          form.setValue("repository", repository, {
            shouldDirty: true,
            shouldValidate: true,
          });
        }
      }),
    [controller, form],
  );

  // A project with no commit has one valid workspace. Leaving it restores the
  // saved default, the value the form would have started with.
  const git = projectGit(scope, repository);
  const inPlace = runsInPlace(git);
  const savedStrategy = defaults.task.workspace_strategy;
  const wasInPlace = useRef(false);

  useEffect(() => {
    // Async defaults can fill the saved value after this project is chosen.
    if (inPlace && strategy !== "current_repo") {
      form.setValue("workspace_strategy", "current_repo");
    } else if (!inPlace && wasInPlace.current) {
      form.setValue("workspace_strategy", savedStrategy);
    }

    wasInPlace.current = inPlace;
  }, [inPlace, strategy, savedStrategy, form]);

  // The project folder runs on its checkout, so only a worktree takes a revision.
  const revisionShown = !inPlace && strategy !== "current_repo";

  return (
    <form noValidate onSubmit={handleSubmit}>
      <Presence show={Object.values(statuses).includes("error")}>
        <div className="form-error form-field-error" role="alert">
          <span>
            {errors?.settings
              ? `Task defaults could not be loaded: ${errors.settings}`
              : "Some task options could not be loaded. See the affected field."}
          </span>
          <Button
            variant="text"
            onClick={() => controller.newTasks.retry(dialog.request)}
          >
            Retry loading
          </Button>
        </div>
      </Presence>
      <ProjectField
        form={form}
        projects={taskProjects(scope)}
        loading={statuses.projects === "loading"}
        contextLoading={statuses.context === "loading"}
        error={errors?.projects}
        contextError={errors?.context}
        disabled={
          busy ||
          statuses.projects !== "ready" ||
          statuses.context === "loading"
        }
        browseDisabled={busy || loading}
        onBrowse={browse}
        allowParent={scope.projects.some(
          (project) => project.kind === "parent",
        )}
      />
      <DescriptionField form={form} disabled={busy} />
      <div className={revisionShown ? "two task-workspace-fields" : undefined}>
        <div>
          <WorkspaceField
            form={form}
            settingsReady={statuses.settings === "ready"}
            settingsLoading={statuses.settings === "loading"}
            inPlace={inPlace}
          />
        </div>
        {revisionShown && (
          <div>
            <RevisionField
              form={form}
              disabled={
                statuses.context !== "ready" || statuses.settings !== "ready"
              }
              loading={
                statuses.context === "loading" ||
                statuses.settings === "loading"
              }
            />
          </div>
        )}
      </div>
      <WorkspaceNoteView
        note={workspaceNote({
          git,
          savedStrategy,
          readOnly: readOnlyRole(selectedWorker.profile),
        })}
      />
      <ProfileField
        form={form}
        readiness={info?.readiness}
        workers={scope.workers}
        loading={
          statuses.workers === "loading" ||
          (statuses.settings === "loading" && !selectedWorker.provider)
        }
        error={errors?.workers}
        disabled={statuses.workers !== "ready" || statuses.settings !== "ready"}
      />
      <ModelFields
        retryCatalog={retryCatalog}
        form={form}
        worker={selectedWorker}
        defaults={defaults}
        workers={project.workers}
        settingsReady={statuses.settings === "ready"}
        workersReady={statuses.workers === "ready"}
        settingsLoading={statuses.settings === "loading"}
        workersLoading={statuses.workers === "loading" || project.pending}
      />
      <ApprovalField
        form={form}
        worker={selectedWorker}
        defaults={defaults}
        disabled={statuses.workers !== "ready" || statuses.settings !== "ready"}
        loading={
          statuses.workers === "loading" ||
          statuses.settings === "loading" ||
          project.pending
        }
      />
      <BudgetFields
        form={form}
        provider={info}
        settingsReady={statuses.settings === "ready"}
        workersReady={statuses.workers === "ready"}
        settingsLoading={statuses.settings === "loading"}
      />
      <FolderTrustDialog
        prompt={prompt}
        busy={busy}
        onChoose={(choice) => void submit(choice)}
        onCancel={() => setPrompt(undefined)}
        restoreFocus={() => document.getElementById("submit")}
      />
      <FormFooter label="Start task" disabled={!canSubmit} />
    </form>
  );
}

export const delegateDialog = defineDialog<"delegate">({
  title: () => "Advanced task",
  subtitle: (_dialog, { conversation }) =>
    conversation ? THREAD_TASK_NOTE : undefined,
  render: (dialog) => <DelegateForm dialog={dialog} />,
  initialFocus: (popup, dialog) =>
    !delegateReadsReady(dialog) || dialog.repository
      ? (popup?.querySelector<HTMLElement>("#description") ?? null)
      : null,
});
