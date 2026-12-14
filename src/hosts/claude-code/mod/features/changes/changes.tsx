import { SCOPES } from "../../../../../panel/features/changes/changes-text.ts";
import type {
  ChangeList,
  ChangesState,
} from "../../../../../panel/features/changes/types.ts";
import { gitInitCommand } from "../../../../../panel/features/projects/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box, Select, Text } from "../../ui/elements.ts";
import { Facts } from "../../ui/facts.tsx";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { view } from "../../ui/view.ts";
import { showDesk, showPage } from "../inspector/navigation.ts";
import {
  Counts,
  countWidth,
  fileCount,
  fileLine,
  FileList,
} from "./file-list.tsx";
import { cleanupShown, WorktreeCleanup } from "./worktree-actions.tsx";

type ChangesProps = { task: Task; changes: ChangesState | undefined };

/** The scope picker, with the refresh that reads the scope again. */
function ScopeRow({ task, changes }: ChangesProps) {
  const { controller } = view();
  const loading = changes?.loading ?? !changes?.error;

  return (
    <Box columnGap="xs" alignItems="center">
      {task.turn > 1 ? (
        <Select
          key="changes-scope"
          value={changes?.scope ?? "task"}
          options={SCOPES}
          onSelect={(value) =>
            controller.run(() =>
              controller.changes.loadChanges(
                value === "turn" ? "turn" : "task",
              ),
            )
          }
        />
      ) : (
        <Help>Whole task</Help>
      )}
      <Box flexGrow={1} />
      {loading && changes?.data && <Help>Updating…</Help>}
      <IconAction
        id="changes-refresh"
        icon="refresh"
        label="Refresh"
        disabled={loading}
        onPress={() => controller.changes.loadChanges()}
      />
    </Box>
  );
}

/** Why some edits are missing from the list, and how Git would record them. */
function MissingEdits({ task, data }: { task: Task; data: ChangeList }) {
  if (!data.unrecorded_commands) return null;

  if (!task.no_git) {
    return (
      <Marked mark={<Icon name="alert" size={14} />}>
        <Box flexShrink={1}>
          <Help>Some changes made by commands weren’t recorded.</Help>
        </Box>
      </Marked>
    );
  }

  return (
    <Box flexDirection="column" gap="xs">
      <Text weight="semibold">No Git repository</Text>
      <Text>
        Edits made by commands weren’t recorded because this folder has no Git.
        Initialize Git to record them from the next turn.
      </Text>
      <CommandLine
        label="Set up Git"
        command={gitInitCommand(task.repository)}
      />
    </Box>
  );
}

/** The scope's files and totals, or what stands in for them. */
function RecordedFiles({ task, changes }: ChangesProps) {
  const { controller } = view();
  const data = changes?.data;

  if (!data) {
    if (!changes?.error) return <Loading label="Reading changes…" />;

    return (
      <Box columnGap="sm" alignItems="center">
        <Box flexShrink={1}>
          <Failure>{changes.error}</Failure>
        </Box>
        <Action
          id="changes-retry"
          label="Retry"
          disabled={changes.loading}
          onPress={() => controller.changes.loadChanges()}
        />
      </Box>
    );
  }

  const { files } = data;
  const turn = data.scope === "turn";
  const width = countWidth(data);

  return (
    <Box flexDirection="column" gap="sm">
      {changes.error && (
        <Failure>
          Couldn’t refresh changes. Showing the last loaded changes.{" "}
          {changes.error}
        </Failure>
      )}
      {files.length ? (
        <Box columnGap={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Text size="heading" weight="semibold">
              {fileCount(files.length)} changed
            </Text>
          </Box>
          <Counts counts={data} width={width} />
        </Box>
      ) : (
        <Box flexDirection="column">
          <Text size="heading" weight="semibold">
            {turn ? "No edits recorded this turn" : "No edits recorded"}
          </Text>
          {turn && task.turn > 1 && (
            <Help>Choose Whole task to see earlier edits.</Help>
          )}
        </Box>
      )}
      <MissingEdits task={task} data={data} />
      <FileList id={`${task.id}:${data.scope}`} files={files} width={width} />
    </Box>
  );
}

/** Where the task's edits live. */
function workspaceFacts(task: Task) {
  const branch = task.branch ?? task.checkout_branch;

  const worktree =
    task.workspace_strategy === "worktree" &&
    (task.workspace_removed ? "Removed" : task.workspace);

  return [
    ...(branch
      ? [
          {
            label: "Branch",
            value: branch,
            note: task.branch_deleted ? "Deleted" : undefined,
          },
        ]
      : []),
    ...(worktree ? [{ label: "Worktree", value: worktree }] : []),
  ];
}

/** Worktree cleanup and the request to review the recorded files, when either applies. */
function changesFooter({ task, changes }: ChangesProps) {
  const { controller, state } = view();
  const data = changes?.data;
  const ask = Boolean(state.conversation && data?.files.length);
  const cleanup = cleanupShown(task, changes);
  if (!ask && !cleanup) return undefined;

  return (
    <Box columnGap="xs" alignItems="center">
      {cleanup && <WorktreeCleanup task={task} read={changes} quiet />}
      <Box flexGrow={1} />
      {ask && data && (
        <Action
          id="changes-ask"
          label="Ask Claude Code"
          disabled={state.busy || changes.loading}
          onPress={() =>
            controller.prepareHandoff(
              task,
              { kind: "changes", scope: data.scope },
              data.files.map(fileLine).join("\n"),
            )
          }
        />
      )}
    </Box>
  );
}

/** The Changes tab: the files the task's tools recorded, by scope. */
export function Changes({ task }: { task: Task }) {
  const { state } = view();
  const changes = state.changes?.task === task.id ? state.changes : undefined;
  const facts = workspaceFacts(task);

  return (
    <Page
      title="Changes"
      subtitle={task.title}
      backLabel="Task"
      onBack={showDesk}
      actions={
        <Action
          id="changes-details"
          label="Details"
          quiet
          onPress={() => showPage("details")}
        />
      }
      footer={changesFooter({ task, changes })}
    >
      <Box flexDirection="column" gap="sm">
        <ScopeRow task={task} changes={changes} />
        <RecordedFiles task={task} changes={changes} />
      </Box>
      {(facts.length > 0 || Boolean(changes?.data?.files.length)) && (
        <Box flexDirection="column" gap="sm">
          {facts.length > 0 && <Facts facts={facts} />}
          {Boolean(changes?.data?.files.length) && (
            <Help>
              Includes committed edits.
              {state.conversation
                ? " Ask Claude Code to review the recorded changes."
                : ""}
            </Help>
          )}
        </Box>
      )}
    </Page>
  );
}
