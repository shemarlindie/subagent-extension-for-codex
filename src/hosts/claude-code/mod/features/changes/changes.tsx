import {
  CHANGES_NOTE,
  SCOPES,
  worktreeCommands,
} from "../../../../../panel/features/changes/changes-text.ts";
import { changesSummary } from "../../../../../panel/features/changes/read-changes.ts";
import type { ChangesState } from "../../../../../panel/features/changes/types.ts";
import {
  firstUnviewed,
  isViewed,
} from "../../../../../panel/features/changes/viewed-files.ts";
import { gitInitCommand } from "../../../../../panel/features/projects/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box, Select, Text } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { ChangedFiles } from "./changed-files.tsx";
import { WorktreeActions } from "./worktree-actions.tsx";

type ChangesProps = { task: Task; changes: ChangesState | undefined };

/** Where the changes are, how to get at them, and which part is shown. */
function ChangesHeader({ task, changes }: ChangesProps) {
  const { controller } = view();
  const data = changes?.data;
  const files = data?.files ?? [];
  const { viewedChanges } = controller.session.get("task", task.id);
  const loading = changes?.loading ?? (!data && !changes?.error);
  const viewed = files.filter((file) => isViewed(viewedChanges, file)).length;
  const resumeAt = firstUnviewed(viewedChanges, files);
  const commands = worktreeCommands(task);

  const summary = [
    ...(data ? [changesSummary({ ...data, files: files.length })] : []),
    ...(files.length ? [`${viewed} of ${files.length} viewed`] : []),
    ...(loading && data ? ["Refreshing…"] : []),
  ].join(" · ");

  const totals = <Text weight="medium">{summary}</Text>;

  return (
    <Box flexDirection="column" gap="xs">
      <Box columnGap="xs" alignItems="center">
        <Box flexGrow={1} flexShrink={1}>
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
            totals
          )}
        </Box>
        {resumeAt && (
          <Action
            id="preview-all"
            label="Review files"
            onPress={() =>
              controller.open({ kind: "file", task, path: resumeAt.path })
            }
          />
        )}
        <IconAction
          id="changes-refresh"
          icon="refresh"
          label="Refresh"
          disabled={loading}
          onPress={() => controller.changes.loadChanges()}
        />
      </Box>
      <Box flexDirection="column">
        {task.turn > 1 && totals}
        <Help>{CHANGES_NOTE}</Help>
      </Box>
      {task.workspace_removed && (
        <Help>The worktree was removed. Recorded edits remain available.</Help>
      )}
      {commands.length > 0 && (
        <Box flexDirection="column">
          {commands.map((command) => (
            <CommandLine {...command} />
          ))}
        </Box>
      )}
      <WorktreeActions task={task} changes={changes} />
    </Box>
  );
}

/** The Changes tab: what the task changed, from recorded tool edits. */
export function Changes({ task }: { task: Task }) {
  const { state } = view();
  const changes = state.changes?.task === task.id ? state.changes : undefined;
  const data = changes?.data;

  const missing = () => {
    if (!data?.unrecorded_commands) return null;

    if (!task.no_git) {
      return <Help>Some changes made by commands weren't recorded.</Help>;
    }

    return (
      <Box flexDirection="column">
        <Help>
          Edits made by commands may be missing because this folder has no Git.
          git init records them from the next turn.
        </Help>
        <CommandLine
          label="Set up Git"
          command={gitInitCommand(task.repository)}
        />
      </Box>
    );
  };

  const content = () => {
    if (!data) {
      return changes?.error ? null : <Loading label="Reading changes…" />;
    }

    if (data.files.length) {
      return <ChangedFiles task={task} files={data.files} />;
    }

    return (
      <Empty>
        {data.scope === "turn"
          ? "No recorded edits from this turn."
          : "No recorded edits."}
      </Empty>
    );
  };

  return (
    <Box flexDirection="column" gap="sm">
      <ChangesHeader task={task} changes={changes} />
      {changes?.error && (
        <Failure>
          {data
            ? "Couldn’t refresh changes. Showing the last loaded changes. "
            : ""}
          {changes.error}
        </Failure>
      )}
      {missing()}
      {content()}
    </Box>
  );
}
