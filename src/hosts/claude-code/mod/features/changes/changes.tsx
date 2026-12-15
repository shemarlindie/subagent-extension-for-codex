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
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { view } from "../../ui/view.ts";
import { showPage, taskHeading } from "../inspector/navigation.ts";
import {
  Counts,
  countWidth,
  fileCount,
  fileLine,
  FileList,
} from "./file-list.tsx";

type ChangesProps = { task: Task; changes: ChangesState | undefined };

/** The scope picker, with the refresh that reads the scope again. */
function ScopeRow({ task, changes }: ChangesProps) {
  const { controller } = view();
  const loading = changes?.loading ?? !changes?.error;

  return (
    <Box columnGap="xs" alignItems="center">
      {task.turn > 1 ? (
        <Select
          key="Changes scope"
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
      <Marked mark={<Icon name="alert" />}>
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
  const { controller, state } = view();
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
      {files.length > 0 && <Help>Includes committed edits.</Help>}
      {state.conversation && files.length > 0 && (
        <Box>
          <Action
            id="changes-ask"
            label="Ask Claude Code"
            disabled={state.busy || changes.loading}
            onPress={() =>
              controller.prepareHandoff(
                task,
                { kind: "changes", scope: data.scope },
                files.map(fileLine).join("\n"),
              )
            }
          />
        </Box>
      )}
      <FileList
        ask={
          state.conversation && !changes.loading && !state.busy
            ? (file) =>
                controller.prepareHandoff(
                  task,
                  { kind: "file", path: file.path, scope: data.scope },
                  fileLine(file),
                )
            : undefined
        }
        id={`${task.id}:${data.scope}`}
        files={files}
        width={width}
      />
    </Box>
  );
}

/** The Changes tab: the files the task's tools recorded, by scope. */
export function Changes({ task }: { task: Task }) {
  const { state } = view();
  const changes = state.changes?.task === task.id ? state.changes : undefined;

  return (
    <Page
      title="Changes"
      {...taskHeading(task)}
      actions={
        <Action
          id="changes-details"
          label="Details"
          quiet
          onPress={() => showPage("details")}
        />
      }
    >
      <Box flexDirection="column" gap="sm">
        <ScopeRow task={task} changes={changes} />
        <RecordedFiles task={task} changes={changes} />
      </Box>
    </Page>
  );
}
