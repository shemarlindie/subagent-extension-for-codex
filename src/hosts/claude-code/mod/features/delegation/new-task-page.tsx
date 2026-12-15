import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { readFailure } from "../../../../../panel/features/delegation/delegate-reads.ts";
import { THREAD_TASK_NOTE } from "../../../../../panel/features/delegation/delegation.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { pickingFiles } from "../attachments/pick-files.ts";
import {
  TrustNotice,
  TrustReview,
  TrustStartActions,
} from "./folder-trust-review.tsx";
import { newTaskDraft } from "./new-task-draft.ts";
import { NewTaskOptions } from "./new-task-options.tsx";
import {
  limitsSummary,
  workerSummary,
  workspaceSummary,
} from "./task-summary.ts";
import { WorkspaceNote } from "./workspace-note.tsx";

/** The composer's local page: its options or the folder trust a start waits on. */
const VIEW = "new-task:view";

/**
 * Starts a task from a first message, sent with Enter. Rows above it show the
 * workspace, worker and limits.
 */
export function NewTaskPage({ newTask }: { newTask: NewTaskState }) {
  const { controller, state, local } = view();
  view().form = "standalone";
  const draft = newTaskDraft(newTask);
  const { values, project, options, profiles, feedback } = draft;
  const { prompt } = feedback;
  const show = (page?: "options" | "trust") => local.navigate(VIEW, page);
  const page = local.get<string>(VIEW);

  if (page === "options") {
    return <NewTaskOptions draft={draft} onDone={() => show()} />;
  }

  if (page === "trust" && prompt) {
    const cancel = () => {
      feedback.set();
      show();
    };

    return (
      <Page
        title="Folder trust"
        subtitle={`${providerName("codex", state.workers)} · ${workspaceSummary(draft).label}`}
        backLabel="New task"
        backDisabled={state.busy}
        onBack={() => show()}
        footer={
          <TrustStartActions
            prompt={prompt}
            onChoose={draft.start}
            onCancel={cancel}
          />
        }
      >
        <TrustReview prompt={prompt} />
      </Page>
    );
  }

  const loading = profiles.loading || project.pending;
  const field = "new-task-message";
  const { statuses, errors } = newTask;
  const readiness = draft.status.info?.readiness;

  return (
    <Page
      title="New task"
      subtitle={state.conversation ? THREAD_TASK_NOTE : undefined}
      backLabel="Tasks"
      backDisabled={state.busy}
      onBack={() => controller.selection.back()}
      footer={
        <Box flexDirection="column" gap="xs">
          <DraftFiles scope="newTask" id={draft.id} />
          <Field
            id={field}
            placeholder="What would you like to work on?"
            rows={4}
            value={values.description}
            autoFocus
            onInput={draft.setDescription}
            redrawOn={hasText}
            onSubmit={() => draft.start()}
          />
          <Box columnGap="xs" alignItems="center">
            <AttachButton scope="newTask" id={draft.id} field={field} />
            <Box flexGrow={1} />
            <Action
              id={`new-task-start`}
              label={state.busy ? "Starting…" : "Start task"}
              primary
              disabled={
                !draft.canStart ||
                pickingFiles(local) ||
                !hasText(values.description)
              }
              onPress={() => draft.start()}
            />
          </Box>
          {readiness?.ready === false ? (
            <Failure>{readiness.message}</Failure>
          ) : (
            feedback.error && <Failure>{feedback.error}</Failure>
          )}
          {Object.values(statuses).includes("error") && (
            <Box columnGap="sm" alignItems="center">
              <Failure>{readFailure(errors)}</Failure>
              <Action
                id={`new-task-retry`}
                label="Retry loading"
                onPress={() => controller.newTasks.retry(newTask.request)}
              />
            </Box>
          )}
          {draft.issue && !loading && <Failure>{draft.issue}</Failure>}
        </Box>
      }
    >
      <Box flexDirection="column">
        <NavRow
          id="new-task-workspace"
          icon="code"
          {...workspaceSummary(draft)}
          detail="Workspace"
          disabled={state.busy}
          onPress={() => show("options")}
        />
        <NavRow
          id="new-task-worker"
          icon="agent"
          {...workerSummary(draft, loading ? undefined : options)}
          detail="Options"
          disabled={state.busy}
          onPress={() => show("options")}
        />
      </Box>
      <Help>{limitsSummary(values)}</Help>
      <WorkspaceNote draft={draft} />
      {prompt && <TrustNotice prompt={prompt} onReview={() => show("trust")} />}
    </Page>
  );
}
