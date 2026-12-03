import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SubmitEvent,
} from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";

import type {
  FolderDecision,
  TrustPrompt,
} from "../../../../core/shared/projects/folder-trust.ts";
import { plainModel } from "../../../../core/shared/providers/model-provider.ts";
import { readOnlyRole } from "../../../../core/shared/tasks/model.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { NewTaskState } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../../shared/components/tooltip.tsx";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { FormFieldHint } from "../../../shared/forms/form-field-hint.tsx";
import { AttachFilesButton } from "../../attachments/attach-files-button.tsx";
import { DraftAttachments } from "../../attachments/draft-attachments.tsx";
import { useDraftFiles } from "../../attachments/use-draft-files.ts";
import {
  DELEGATE_FORM_FIELDS,
  workerChoices,
} from "../delegate-initial-values.ts";
import type { DelegateValues } from "../delegate-values.ts";
import { composerWorker, projectGit, workerChoice } from "../delegation.ts";
import { WorkspaceNoteView } from "../fields/workspace-note-view.tsx";
import { TaskTrustPrompt } from "../task-trust-prompt.tsx";
import {
  useAsyncDefaults,
  useWorkerPermissions,
} from "../use-async-defaults.ts";
import { useProjectWorkers } from "../use-project-workers.ts";
import { workspaceNote } from "../workspace-note.ts";
import { newTaskInitialValues, newTaskSessionId } from "./new-task-values.ts";
import { NewTaskOptions } from "./options/new-task-options.tsx";

type NewTaskComposerProps = { newTask: NewTaskState };

const HINT = "Enter to start · Shift + Enter for a new line";

/** Why the composer's options are unavailable, for a failed read. */
function readFailure(errors: NewTaskState["errors"]) {
  if (errors?.settings) {
    return `Task defaults could not be loaded: ${errors.settings}`;
  }

  return `Some task options could not be loaded: ${Object.values(errors ?? {}).join(" ")}`;
}

/**
 * Starts a task from a first message, sent with Enter. The chips below the
 * message choose the project, profile, model, reasoning and permission
 * mode, and **More options** opens the Advanced task dialog with them.
 */
export function NewTaskComposer({ newTask }: NewTaskComposerProps) {
  const controller = useController();

  const scope = useSnapshot(DELEGATE_FORM_FIELDS);
  const busy = useSnapshot((state) => state.busy);

  const dialogOpen = useSnapshot((state) => Boolean(state.dialog));

  // A different conversation closes the composer, so the id stays fixed.
  const sessionId = newTaskSessionId(
    useSnapshot((state) => state.conversation),
  );

  // Read once: the draft saved on each keystroke must not render the composer.
  const [savedAtMount] = useState(
    () => controller.session.get("newTask", sessionId).draft,
  );

  const attachments = useDraftFiles("newTask", sessionId, busy);
  const initialValues = newTaskInitialValues(newTask, scope);

  const form = useForm<DelegateValues>({
    defaultValues: { ...initialValues, ...savedAtMount },
  });

  const input = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  useAsyncDefaults(form, initialValues, savedAtMount);

  // Keep the message and changed options in session memory until sent.
  useEffect(() => {
    const subscription = form.watch((_values, { name }) => {
      if (!name) return;
      const field = name.split(".")[0] as keyof DelegateValues;

      const { session } = controller;

      session.update("newTask", sessionId, {
        draft: {
          ...session.get("newTask", sessionId).draft,
          [field]: form.getValues(field),
          // A permission choice belongs to the worker that offered it.
          ...(field === "permission_mode" && {
            profile: form.getValues("profile"),
            model: form.getValues("model"),
          }),
        },
      });
    });

    return () => subscription.unsubscribe();
  }, [form, controller, sessionId]);

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const [chosenRepository, profile, model] = useWatch({
    control: form.control,
    name: ["repository", "profile", "model"],
  });

  // Whether there's a message, so a keystroke renders only the textarea.
  const hasMessage = useWatch({
    control: form.control,
    name: "description",
    compute: (description) => Boolean(description.trim()),
  });

  // A scoped panel targets its project; the chip only shows for All projects.
  const repository = scope.repository ?? chosenRepository;
  const project = useProjectWorkers(repository, scope.workers);

  const worker = composerWorker(
    { profile, model },
    newTask.defaults,
    project.workers,
  );

  useWorkerPermissions(
    form,
    worker,
    newTask.defaults,
    project.workers,
    savedAtMount,
  );

  const { statuses, errors } = newTask;

  const readsReady = Object.values(statuses).every(
    (status) => status === "ready",
  );

  const failed = Object.values(statuses).some((status) => status === "error");

  const readiness = scope.workers.find(
    (item) => item.provider === workerChoice(worker).provider,
  )?.readiness;

  const actionBusy = busy || attachments.pending;

  const canSubmit =
    readsReady &&
    !actionBusy &&
    hasMessage &&
    Boolean(repository) &&
    workerChoices(scope.workers).includes(worker) &&
    readiness?.ready !== false;

  const [prompt, setPrompt] = useState<TrustPrompt>();

  const submit = (
    decision?: FolderDecision,
    event?: SubmitEvent<HTMLFormElement>,
  ) =>
    form.handleSubmit(async (values) => {
      setError(undefined);

      const failure = await controller.newTasks.start(
        {
          ...values,
          repository,
          description: values.description.trim(),
          // Another project's checkout starts from its own HEAD.
          revision: repository === scope.repository ? values.revision : "HEAD",
        },
        worker,
        box.current?.offsetHeight,
        attachments.files,
        decision,
      );

      // On success the composer closes and the controller clears its draft.
      if (typeof failure === "string") {
        setPrompt(undefined);
        setError(failure);
      } else if (failure) {
        setPrompt(failure);
      }
    })(event);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit) void submit(undefined, event);
  }

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSubmit) void submit();
    } else if (event.key === "Escape" && !form.getValues("description")) {
      event.preventDefault();
      controller.selection.back();
    }
  };

  const advanced = () => {
    const values = { ...form.getValues(), repository };

    // Pending defaults are placeholders, not saved choices. Let Advanced
    // fill them from its reads instead of pinning a blank profile or effort.
    // The model keeps its tag only where Advanced's suggestions do.
    const draft = {
      description: values.description,
      model: plainModel(values.model, project.workers),
      ...(values.repository ? { repository: values.repository } : {}),
      ...(values.profile ? { profile: values.profile } : {}),
      ...(values.reasoning_effort
        ? { reasoning_effort: values.reasoning_effort }
        : {}),
      ...((statuses.settings === "ready" && statuses.workers === "ready") ||
      "permission_mode" in savedAtMount
        ? { permission_mode: values.permission_mode }
        : {}),
    };

    // The files go with the draft, replacing any an earlier form left.
    controller.session.update("delegate", sessionId, {
      files: attachments.files,
      fileErrors: undefined,
    });

    controller.run(() => controller.delegate(draft));
  };

  const { ref: messageRef, ...messageField } = form.register("description");

  const setInput = (element: HTMLTextAreaElement | null) => {
    input.current = element;
    messageRef(element);
  };

  return (
    <FormProvider {...form}>
      {/* Chat's composer layout, so sending leaves the box where Chat's will be. */}
      <form
        className="chat-composer new-task-composer"
        noValidate
        aria-busy={busy || undefined}
        onSubmit={handleSubmit}
      >
        <div className="chat-composer-body">
          <DraftAttachments attachments={attachments} disabled={busy} />
          <div className="chat-composer-input-row">
            {/* Holds the place of Chat's hide-composer caret. */}
            <span className="chat-composer-gutter" aria-hidden="true" />
            <div
              ref={box}
              className="chat-composer-box new-task-box"
              {...attachments.dropTarget}
            >
              <textarea
                id="new-task-message"
                aria-label="Task message"
                aria-describedby="new-task-hint"
                rows={2}
                maxLength={20000}
                placeholder="Describe the task."
                disabled={busy}
                {...messageField}
                ref={setInput}
                onKeyDown={keys}
              />
              <div className="new-task-box-footer">
                <NewTaskOptions
                  newTask={newTask}
                  state={scope}
                  project={project}
                  worker={worker}
                />
                <div className="chat-composer-actions">
                  <AttachFilesButton
                    disabled={busy}
                    onFiles={attachments.add}
                  />
                  <Button
                    variant="text"
                    className="new-task-more"
                    disabled={actionBusy || dialogOpen}
                    onClick={advanced}
                  >
                    More options…
                  </Button>
                  <TooltipWrapper label="Start task (Enter)">
                    <Button
                      type="submit"
                      variant="primary"
                      className="chat-icon-button"
                      aria-label="Start task"
                      disabled={!canSubmit}
                    >
                      <Icon name="enter" size={12} />
                    </Button>
                  </TooltipWrapper>
                </div>
              </div>
            </div>
          </div>
          <div className="chat-composer-meta chat-composer-field-feedback">
            <FormFieldHint id="new-task-hint" message={HINT} />
          </div>
          <div className="chat-composer-field-feedback">
            <WorkspaceNoteView
              note={workspaceNote({
                git: projectGit(scope, repository),
                savedStrategy: newTask.defaults?.task.workspace_strategy,
                readOnly: readOnlyRole(profile),
              })}
            />
          </div>
        </div>
        {failed && (
          <div
            className="form-error chat-error chat-composer-field-feedback new-task-error"
            role="alert"
          >
            <span>{readFailure(errors)}</span>
            <Button variant="text" onClick={() => controller.newTasks.retry()}>
              Retry loading
            </Button>
          </div>
        )}
        <FormFieldError
          className="chat-error chat-composer-field-feedback"
          message={
            readiness?.ready === false
              ? readiness.message
              : (error ?? form.formState.errors.root?.settings?.message)
          }
        />
      </form>
      <TaskTrustPrompt
        prompt={prompt}
        busy={busy}
        onChoose={(choice) => void submit(choice)}
        onCancel={() => setPrompt(undefined)}
        restoreFocus={() => document.getElementById("new-task-message")}
      />
    </FormProvider>
  );
}
