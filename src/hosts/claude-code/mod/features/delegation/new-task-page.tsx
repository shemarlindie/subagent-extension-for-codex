import type {
  FolderDecision,
  TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { readOnlyRole } from "../../../../../core/shared/tasks/model.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { isLoaded } from "../../../../../panel/features/attachments/draft-file.ts";
import { readFailure } from "../../../../../panel/features/delegation/delegate-reads.ts";
import {
  projectGit,
  taskWorkerStatus,
  THREAD_TASK_NOTE,
} from "../../../../../panel/features/delegation/delegation.ts";
import { advancedDraft } from "../../../../../panel/features/delegation/new-task/new-task-values.ts";
import { workspaceNote } from "../../../../../panel/features/delegation/workspace-note.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Warning } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { FolderTrustPrompt } from "../projects/folder-trust-prompt.tsx";
import { newTaskDraft } from "./new-task-draft.ts";
import { NEW_TASK_ERROR, NewTaskOptions } from "./new-task-options.tsx";

const TRUST = "new-task:trust";

/** Says how a task will edit a project with no commit, when it matters. */
export const WorkspaceNote = (props: Parameters<typeof workspaceNote>[0]) => {
  const note = workspaceNote(props);

  if (!note) return null;

  return note.warning ? (
    <Warning>{note.message}</Warning>
  ) : (
    <Help>{note.message}</Help>
  );
};

/**
 * Starts a task from a first message, sent with Enter. **More options** opens
 * the Advanced task form with the same choices.
 */
export function NewTaskPage({ newTask }: { newTask: NewTaskState }) {
  const { controller, state, local } = view();
  const draft = newTaskDraft(newTask);
  const { id, values, worker, project } = draft;
  const { files = [] } = controller.session.get("newTask", id);
  const { statuses, defaults, errors } = newTask;
  const reads = Object.values(statuses);
  const { ready, info } = taskWorkerStatus(state.workers, worker);
  const prompt = local.get<TrustPrompt | undefined>(TRUST, undefined);
  const error = local.get<string | undefined>(NEW_TASK_ERROR, undefined);

  const canStart =
    ready &&
    reads.every((status) => status === "ready") &&
    !project.pending &&
    !state.busy &&
    Boolean(values.repository);

  const start = async (decision?: FolderDecision) => {
    // The message can be newer than the last drawing.
    const { draft: latest } = controller.session.get("newTask", id);
    const description = latest.description?.trim();
    if (!canStart || !description) return;
    local.hold(NEW_TASK_ERROR, undefined);

    const failure = await controller.newTasks.start(
      {
        ...values,
        description,
        // Another project's checkout starts from its own HEAD.
        revision:
          values.repository === state.repository ? values.revision : "HEAD",
      },
      worker.provider,
      undefined,
      decision,
    );

    const message = typeof failure === "string" ? failure : undefined;
    local.hold(TRUST, message ? undefined : failure);
    local.set(NEW_TASK_ERROR, message);
  };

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
      title="New task"
      subtitle={state.conversation ? THREAD_TASK_NOTE : undefined}
      backLabel="Tasks"
      backDisabled={state.busy}
      onBack={() => controller.selection.back()}
    >
      <Box flexDirection="column" gap="xs">
        <Field
          id="new-task-message"
          placeholder="What would you like to work on?"
          rows={5}
          value={values.description}
          autoFocus
          onInput={(description) => draft.update({ description })}
          onSubmit={() => start()}
        />
        <DraftFiles scope="newTask" id={id} />
        <Box columnGap="xs" alignItems="center">
          <Box flexGrow={1}>
            <AttachButton scope="newTask" id={id} />
          </Box>
          <Action
            id="new-task-advanced"
            label="More options…"
            quiet
            disabled={state.busy || !files.every(isLoaded)}
            onPress={advanced}
          />
          <Action
            id="new-task-start"
            label={state.busy ? "Starting…" : "Start task"}
            primary
            disabled={!canStart || !values.description.trim()}
            onPress={() => start()}
          />
        </Box>
        {info?.readiness?.ready === false ? (
          <Failure>{info.readiness.message}</Failure>
        ) : (
          error && <Failure>{error}</Failure>
        )}
        {reads.includes("error") && (
          <Box columnGap="sm" alignItems="center">
            <Failure>{readFailure(errors)}</Failure>
            <Action
              id="new-task-retry"
              label="Retry loading"
              onPress={() => controller.newTasks.retry(newTask.request)}
            />
          </Box>
        )}
        {prompt && (
          <FolderTrustPrompt
            prompt={prompt}
            onChoose={start}
            onCancel={() => local.set(TRUST, undefined)}
          />
        )}
      </Box>
      <Box flexDirection="column" gap="xs">
        <NewTaskOptions newTask={newTask} draft={draft} />
        <WorkspaceNote
          git={projectGit(state, values.repository)}
          savedStrategy={defaults?.task.workspace_strategy}
          readOnly={readOnlyRole(worker.profile)}
        />
      </Box>
    </Page>
  );
}
