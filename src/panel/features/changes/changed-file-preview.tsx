import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { LoadingSpinner } from "../../shared/components/loading-spinner/loading-spinner.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { defineDialog } from "../../shared/dialogs/dialog-definition.ts";
import { formatBytes } from "../../shared/utils/format.ts";
import { scrollContainer } from "../../shared/utils/scroll-container.ts";
import { DiffFile } from "../file-preview/diff/diff-file.tsx";
import { fileFormat, type FileView } from "../file-preview/file-format.ts";
import { FilePreviewHeading } from "../file-preview/file-preview-heading.tsx";
import { FilePreviewOptions } from "../file-preview/file-preview-options.tsx";
import { FilePreview } from "../file-preview/file-preview.tsx";
import { FileToolbar } from "../file-preview/file-toolbar.tsx";
import { Progress } from "../file-preview/progress.tsx";
import { usePreviewRead } from "../file-preview/use-preview-read.ts";
import type { Task } from "../tasks/types.ts";
import { AskFileButton } from "./ask-file-button.tsx";
import { ChangedFileNav } from "./changed-file-nav.tsx";
import { listedDiffs } from "./changed-files.ts";
import { DiffReadError } from "./diff-read-error.tsx";
import { OpenFileButton } from "./open-file-button.tsx";
import { useViewedFiles } from "./use-viewed-files.ts";
import { isViewed, nextUnviewed } from "./viewed-files.ts";
import { ViewedToggle } from "./viewed-toggle.tsx";

/** The task's changed files, as the Changes tab last listed them. */
function useChangedFiles(task: Task) {
  const changes = useSnapshot((state) => state.changes);

  return (changes?.task === task.id && changes.data?.files) || [];
}

/** A listed file's diff read, which starts once the preview shows the file. */
function useFileDiff(task: Task, path: string) {
  const controller = useController();
  const file = useChangedFiles(task).find((file) => file.path === path);

  const diff = useSnapshot((state) => listedDiffs(state, task.id)?.get(path));

  const needsDiff = Boolean(file && !file.incomplete);

  useEffect(() => {
    if (needsDiff && !diff) {
      controller.run(() => controller.changes.loadDiff(path));
    }
  }, [controller, needsDiff, diff, path]);

  return diff;
}

type ChangedFileViewedProps = {
  task: Task;
  path: string;
  /** Called once the file is marked viewed, to move on to the next unread one. */
  onViewed: (next?: string) => void;
};

/** The shown file's Viewed checkbox, when it is a changed file. */
function ChangedFileViewed({ task, path, onViewed }: ChangedFileViewedProps) {
  const files = useChangedFiles(task);
  const [viewed, setViewed] = useViewedFiles(task.id);
  const file = files.find((file) => file.path === path);

  if (!file) return null;

  const handleChange = (value: boolean) => {
    setViewed(file, value);
    if (value) onViewed(nextUnviewed(viewed, files, file)?.path);
  };

  return (
    <ViewedToggle
      path={path}
      viewed={isViewed(viewed, file)}
      onChange={handleChange}
    />
  );
}

type ChangedFilePreviewProps = {
  task: Task;
  path: string;
};

/**
 * A changed file as it is now: a preview, or why there is none. Moving to
 * another file keeps this one showing until the next is read, so the layout
 * changes once rather than through a loading state.
 */
export function ChangedFilePreview({ task, path }: ChangedFilePreviewProps) {
  const controller = useController();
  const args = useMemo(() => ({ task_id: task.id, path }), [task.id, path]);
  const last = usePreviewRead("get_changed_file", args);
  const read = last?.args.task_id === task.id ? last : undefined;
  // The file showing: the one asked for once read, until then the last one.
  const shown = read?.args.path ?? path;
  const loading = read?.args.path !== path;
  const diffRead = useFileDiff(task, shown);
  const diff = diffRead?.status === "ready" ? diffRead.diff : undefined;

  const file = read?.status === "ready" ? read.page : undefined;

  const progress =
    loading && read ? <Progress label={`Loading ${path}`} /> : null;

  // Kept across files, so stepping through them stays in, say, Diff.
  const [view, setView] = useState<FileView>();

  const wrapLines = useSnapshot(
    (state) => state.panelSettings.changes_wrap_lines,
  );

  const root = useRef<HTMLDivElement>(null);
  // Viewed was used to move on, so the next file's Viewed takes focus.
  const refocusViewed = useRef(false);

  const handleViewed = (next?: string) => {
    if (!next) return;
    refocusViewed.current = true;
    controller.showChangedFile(next);
  };

  const viewedToggle = (
    <ChangedFileViewed task={task} path={shown} onViewed={handleViewed} />
  );

  // The file as it is now, which a deleted file or removed workspace lacks.
  const openButton = (file?.state === "present" ||
    file?.state === "binary") && (
    <OpenFileButton taskId={task.id} path={shown} disabled={loading} />
  );

  const askButton = (
    <AskFileButton
      task={task}
      path={shown}
      disabled={loading}
      contextText={
        file?.content ??
        diff?.chunks
          .flatMap((chunk) => [
            chunk.content,
            ...chunk.changes.map((change) => change.content),
          ])
          .join("\n")
      }
    />
  );

  const failure = diffRead?.status !== "ready" ? diffRead?.error : undefined;

  // Collapses once Retry reads the diff, so the file slides up.
  const diffError = (
    <Presence show={failure !== undefined}>
      {failure !== undefined && (
        <DiffReadError
          error={failure}
          retrying={diffRead?.status === "loading"}
          onRetry={() =>
            controller.run(() => controller.changes.loadDiff(shown))
          }
        />
      )}
    </Presence>
  );

  const firstRead = loading && !read;

  // Each file starts at its top.
  useLayoutEffect(() => {
    if (root.current) scrollContainer(root.current).scrollTop = 0;

    // A file of another kind remounts the toolbar, which drops focus. Only
    // dropped focus moves, not focus the user took elsewhere meanwhile.
    if (refocusViewed.current) {
      const active = document.activeElement;

      refocusViewed.current = false;

      if (
        !active ||
        active === document.body ||
        active.getAttribute("role") === "dialog"
      ) {
        root.current?.querySelector<HTMLElement>(".viewed-toggle")?.focus();
      }
    }
  }, [shown]);

  return (
    <div
      className="changed-file-preview"
      ref={root}
      aria-busy={loading}
      data-stale={loading && Boolean(read)}
      data-initial-loading={firstRead || undefined}
    >
      {firstRead && (
        <div
          className="file-preview-loading"
          role="status"
          aria-label="Loading file preview"
        >
          <LoadingSpinner />
        </div>
      )}
      {!firstRead && file?.state === "present" && (
        <FilePreview
          file={{
            path: shown,
            content: file.content ?? "",
            mime_type: file.mime_type,
          }}
          beforeActions={
            <>
              {openButton}
              {askButton}
            </>
          }
          actions={viewedToggle}
          diff={diff}
          before={diffError}
          view={view}
          onViewChange={setView}
          progress={progress}
          alwaysShowViews
          wrapLines={wrapLines}
        />
      )}
      {!firstRead && file?.state !== "present" && (
        <div className="file-preview" data-wrap-lines={wrapLines}>
          <FileToolbar
            path={shown}
            format={fileFormat({
              path: shown,
              content: "",
              mime_type: file?.mime_type,
            })}
          >
            <span className="toolbar-actions">
              {openButton}
              {askButton}
              {viewedToggle}
            </span>
            {progress}
          </FileToolbar>
          <div className="file-preview-body">
            {read.status === "error" && (
              <p className="form-error" role="alert">
                {read.message}
              </p>
            )}
            {file?.state === "unavailable" && (
              <p className="help">
                The workspace was removed, so this file is unavailable.
              </p>
            )}
            {file?.state === "deleted" && (
              <>
                <p className="help file-preview-note">Deleted</p>
                {/* What it held, so reviewing every file misses nothing. */}
                {diff && (
                  <div className="diff-view">
                    <DiffFile file={diff} initiallyOpen />
                  </div>
                )}
                {diffError}
              </>
            )}
            {file?.state === "binary" && (
              <p className="help">
                Binary file changed · {formatBytes(file.size)}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export const changedFileDialog = defineDialog<"file">({
  title: ({ path }) => path,
  render: ({ task, path }) => <ChangedFilePreview task={task} path={path} />,
  // Keep navigation mounted across files.
  headingActions: ({ task, path }) => (
    <FilePreviewHeading>
      <ChangedFileNav task={task} path={path} />
      <FilePreviewOptions setting="changes_wrap_lines" />
    </FilePreviewHeading>
  ),
});
