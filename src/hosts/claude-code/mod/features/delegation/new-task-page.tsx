import { readOnlyRole } from "../../../../../core/shared/tasks/model.ts";
import type {
  DialogReadStatus,
  NewTaskState,
} from "../../../../../panel/app/state/types.ts";
import { initialDelegateStatuses } from "../../../../../panel/features/delegation/delegate-reads.ts";
import {
  projectGit,
  THREAD_TASK_NOTE,
} from "../../../../../panel/features/delegation/delegation.ts";
import { settingsSummary } from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import { workspaceNote } from "../../../../../panel/features/delegation/workspace-note.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { Page } from "../../layout/page.tsx";
import type { Loaded } from "../../runtime/local-state.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help, Warning } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import {
  TrustNotice,
  TrustReview,
  TrustStartActions,
} from "./folder-trust-review.tsx";
import { newTaskDraft } from "./new-task-draft.ts";
import { NewTaskOptions } from "./new-task-options.tsx";
import { QuickComposer } from "./quick-composer.tsx";
import { workspaceSummary } from "./task-summary.ts";

/** The composer's local page: its options or the folder trust a start waits on. */
const VIEW = "new-task:view";

/**
 * The task list's settings reads. Leaving for another page, such as Settings,
 * or changing scope reads them again.
 */
const QUICK_SETTINGS = "page:quick-start:settings:";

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
 * Starts a task from a first message, sent with Enter. Rows above it show the
 * workspace and worker, and open their options and the Advanced task form.
 */
export function NewTaskPage({ newTask }: { newTask: NewTaskState }) {
  const { controller, state, local } = view();
  const draft = newTaskDraft(newTask);
  const { values, worker, project, options, permission, feedback } = draft;
  const { prompt } = feedback;
  const show = (page?: "options" | "trust") => local.navigate(VIEW, page);
  const page = local.get<string>(VIEW);

  if (page === "options") {
    return (
      <NewTaskOptions newTask={newTask} draft={draft} onDone={() => show()} />
    );
  }

  if (page === "trust" && prompt) {
    const cancel = () => {
      feedback.set();
      show();
    };

    return (
      <Page
        title="Folder trust"
        subtitle={`${providerName("codex", state.workers)} · ${workspaceSummary(values).label}`}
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

  const { statuses, defaults } = newTask;
  const workspace = workspaceSummary(values);

  const loading =
    statuses.workers === "loading" ||
    statuses.settings === "loading" ||
    project.pending;

  const settings = settingsSummary(options, project.workers, permission, [
    values.model,
    values.reasoning_effort,
    permission.value,
  ]);

  return (
    <Page
      title="New task"
      subtitle={state.conversation ? THREAD_TASK_NOTE : undefined}
      backLabel="Tasks"
      backDisabled={state.busy}
      onBack={() => controller.selection.back()}
      footer={
        <Box flexDirection="column" gap="xs">
          <Text dimColor size="footnote">
            Quick start
          </Text>
          <QuickComposer
            id="new-task"
            newTask={newTask}
            draft={draft}
            placeholder="What would you like to work on?"
            rows={4}
            autoFocus
            onRetry={() => controller.newTasks.retry(newTask.request)}
          />
        </Box>
      }
    >
      <Box flexDirection="column" gap="xs">
        <NavRow
          id="new-task-workspace"
          icon="code"
          label={workspace.label}
          {...(workspace.subtitle ? { subtitle: workspace.subtitle } : {})}
          detail="Workspace"
          disabled={state.busy}
          onPress={() => show("options")}
        />
        <NavRow
          id="new-task-worker"
          icon="agent"
          label={loading ? "Loading settings…" : settings.model}
          {...(!loading && settings.details
            ? { subtitle: settings.details }
            : {})}
          detail="Options"
          disabled={state.busy}
          onPress={() => show("options")}
        />
      </Box>
      <WorkspaceNote
        git={projectGit(state, values.repository)}
        savedStrategy={defaults?.task.workspace_strategy}
        readOnly={readOnlyRole(worker.profile)}
      />
      {prompt && <TrustNotice prompt={prompt} onReview={() => show("trust")} />}
    </Page>
  );
}

/** A pane read's status, as a form's reads report theirs. */
function readStatus({ loading, error }: Loaded<unknown>): DialogReadStatus {
  if (loading) return "loading";

  return error ? "error" : "ready";
}

/**
 * The task list's composer, which starts a task without leaving the list. It
 * shares the New task page's draft, and **More options** opens that page.
 */
export function QuickStart() {
  const { controller, state, local } = view();

  // The list keeps projects, workers and context current. The loader keeps
  // the latest settings read with the profile choices saved since.
  const read = local.load(QUICK_SETTINGS + state.scopeVersion, () =>
    controller.newTasks.readDefaults(),
  );

  const settings = readStatus(read);

  const defaults =
    settings === "ready" ? controller.newTasks.savedDefaults() : undefined;

  const newTask: NewTaskState = {
    scope: state.scopeVersion,
    request: 0,
    statuses: { ...initialDelegateStatuses(state), settings },
    ...(defaults ? { defaults } : {}),
    ...(read.error ? { errors: { settings: read.error } } : {}),
  };

  const draft = newTaskDraft(newTask);
  const { prompt } = draft.feedback;
  const workspace = workspaceSummary(draft.values);

  return (
    <Box flexDirection="column" gap="xs">
      <Box columnGap="sm" alignItems="center">
        <Box flexGrow={1} flexShrink={1}>
          <Text weight="medium">Quick start</Text>
        </Box>
        <Action
          id="quick-start-more"
          hotkey="n"
          label="More options"
          quiet
          disabled={!state.connected || state.busy}
          onPress={() => controller.newTasks.open()}
        />
      </Box>
      <Text dimColor size="footnote" wrap="truncate-end">
        {[workspace.label, workspace.subtitle].filter(Boolean).join(" · ")}
      </Text>
      {prompt ? (
        <Box flexDirection="column" gap="sm">
          <TrustReview prompt={prompt} />
          <TrustStartActions
            prompt={prompt}
            onChoose={draft.start}
            onCancel={() => draft.feedback.set()}
          />
        </Box>
      ) : (
        <QuickComposer
          id="quick-start"
          newTask={newTask}
          draft={draft}
          placeholder="Describe a task…"
          rows={2}
          onRetry={() => local.clear(QUICK_SETTINGS)}
        />
      )}
    </Box>
  );
}
