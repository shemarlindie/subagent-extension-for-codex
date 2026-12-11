import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";

import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { CommandLine } from "../../shared/components/command-line/command-line.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { Progress } from "../file-preview/progress.tsx";
import type { Task } from "../tasks/types.ts";
import { CHANGES_NOTE, SCOPES, worktreeCommands } from "./changes-text.ts";
import { changesSummary } from "./read-changes.ts";
import type { ChangesState } from "./types.ts";
import { useViewedFiles } from "./use-viewed-files.ts";
import { firstUnviewed, isViewed } from "./viewed-files.ts";
import { WorktreeActions } from "./worktree-actions.tsx";

type ChangesHeaderProps = {
  task: Task;
  changes?: ChangesState;
};

/** Where the changes are, how to get at them, and which part is shown. */
export function ChangesHeader({ task, changes }: ChangesHeaderProps) {
  const controller = useController();
  const data = changes?.data;
  const loading = changes?.loading ?? (!data && !changes?.error);

  const summary = data
    ? changesSummary({ ...data, files: data.files.length })
    : "";

  const commands = worktreeCommands(task);
  const [viewed] = useViewedFiles(task.id);
  const files = data?.files ?? [];
  const viewedCount = files.filter((file) => isViewed(viewed, file)).length;
  const loadingNote = data ? "Refreshing changes…" : "Reading changes…";
  // Preview all picks up where the reader left off.
  const resumeAt = firstUnviewed(viewed, files);

  return (
    <div className="changes-header">
      <div className="changes-toolbar" data-has-scope={task.turn > 1}>
        {/* A task's first turn is the whole task, so the choice waits for a second. */}
        {task.turn > 1 && (
          <ToggleGroup
            className="view-switch"
            aria-label="Changes to show"
            value={[changes?.scope ?? "task"]}
            onValueChange={(value) =>
              value[0] &&
              controller.run(() => controller.changes.loadChanges(value[0]))
            }
          >
            {SCOPES.map((scope) => (
              <Toggle
                key={scope.value}
                value={scope.value}
                className="view-option"
              >
                {scope.label}
              </Toggle>
            ))}
          </ToggleGroup>
        )}
        <div className="changes-summary-row">
          <span className="changes-summary text-ellipsis" title={summary}>
            {summary}
          </span>
          {files.length > 0 && (
            <span className="changes-viewed">
              {viewedCount} of {files.length} viewed
            </span>
          )}
          <span className="changes-status" role="status" data-initial={!data}>
            {loading ? loadingNote : ""}
          </span>
        </div>
        {resumeAt && (
          <Button
            variant="ghost"
            className="changes-preview-all"
            aria-label="Preview all changes"
            onClick={() =>
              controller.open({ kind: "file", task, path: resumeAt.path })
            }
          >
            <Icon name="eye" size={14} />
            Preview all
          </Button>
        )}
        <TooltipWrapper label="Refresh changes">
          <Button
            variant="ghost"
            className="toolbar-icon-button changes-refresh"
            aria-label="Refresh changes"
            disabled={loading}
            onClick={() =>
              controller.run(() => controller.changes.loadChanges())
            }
          >
            <Icon name="refresh" size={14} />
          </Button>
        </TooltipWrapper>
        {loading && data && <Progress label="Refreshing changes" />}
      </div>
      <p className="help changes-note">{CHANGES_NOTE}</p>
      {task.workspace_removed && (
        <p className="help changes-note">
          The worktree was removed. Recorded edits remain available.
        </p>
      )}
      {commands.length > 0 && (
        <>
          <div className="changes-commands">
            {commands.map(({ label, command }) => (
              <CommandLine key={label} label={label} command={command} />
            ))}
          </div>
          <div className="changes-worktree-actions">
            <WorktreeActions task={task} changes={changes} />
          </div>
        </>
      )}
    </div>
  );
}
