import { listedDiffs } from "../../../../../panel/features/changes/changed-files.ts";
import type { ChangedFileContent } from "../../../../../panel/features/changes/types.ts";
import {
  isViewed,
  markViewed,
  nextUnviewed,
} from "../../../../../panel/features/changes/viewed-files.ts";
import { readPreviewPages } from "../../../../../panel/features/file-preview/read-preview-pages.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { formatBytes } from "../../../../../panel/shared/utils/format.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Link, Text } from "../../ui/elements.ts";
import { Help, Loading } from "../../ui/feedback.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { view } from "../../ui/view.ts";
import { FileView } from "../files/file-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";
import { FileDiffView } from "./file-diff.tsx";

const VIEW = "dialog:file-view";

type FilePageProps = { task: Task; path: string };

/** The file as it is now, or why it can't show. */
function CurrentFile({ task, path }: FilePageProps) {
  const { state } = view();
  const read = readFile(task, path);
  if (read.loading) return <Loading />;
  if (!read.value) return <Text color="error">{read.error}</Text>;
  const { value } = read;

  switch (value.state) {
    case "present":
      return (
        <FileView
          file={{
            path,
            content: value.content ?? "",
            mime_type: value.mime_type,
          }}
        />
      );
    case "unavailable":
      return (
        <Help>The workspace was removed, so this file is unavailable.</Help>
      );
    case "binary":
      return <Text>Binary file changed · {formatBytes(value.size)}</Text>;

    case "deleted": {
      const file =
        state.changes?.task === task.id
          ? state.changes.data?.files.find((item) => item.path === path)
          : undefined;

      // What it held, so reviewing every file misses nothing.
      return (
        <Box flexDirection="column">
          <Help>Deleted</Help>
          {file && (
            <FileDiffView
              taskId={task.id}
              file={file}
              diff={listedDiffs(state, task.id)?.get(path)}
            />
          )}
        </Box>
      );
    }
  }
}

function readFile(task: Task, path: string) {
  const { controller, local } = view();

  return local.load(`dialog:file:${task.id}:${task.turn}:${path}`, () =>
    readPreviewPages((cursor) =>
      controller.tool<ChangedFileContent>("get_changed_file", {
        task_id: task.id,
        path,
        ...(cursor ? { cursor } : {}),
      }),
    ),
  );
}

/** A changed file as it is now or as its diff, with the way to the others. */
export function FileDialogPage({ task, path }: FilePageProps) {
  const { controller, state, local, host } = view();

  const files =
    (state.changes?.task === task.id && state.changes.data?.files) || [];

  const index = files.findIndex((file) => file.path === path);
  const file = files[index];
  const { viewedChanges } = controller.session.get("task", task.id);
  const shown = local.get<"file" | "diff">(VIEW, "file");
  const read = readFile(task, path);
  const content = read.value?.content;
  const previous = files[index - 1];
  const next = files[index + 1];

  const show = (target: string) => {
    controller.showChangedFile(target);

    return host.scrollTo("start");
  };

  const mark = (value: boolean) => {
    if (!file) return;
    const unread = nextUnviewed(viewedChanges, files, file);
    markViewed(controller, task.id, file, value);
    host.redraw();
    if (value && unread) void show(unread.path);
  };

  return (
    <Box flexDirection="column" gap={1}>
      <Box columnGap={2} flexWrap="wrap">
        {file && (
          <Action
            id="file-toggle-view"
            label={shown === "file" ? "Show diff" : "Show file"}
            onPress={() => local.set(VIEW, shown === "file" ? "diff" : "file")}
          />
        )}
        {previous && (
          <Action
            id="file-previous"
            label="‹ Previous"
            quiet
            onPress={() => show(previous.path)}
          />
        )}
        {file && (
          <Text dimColor>
            {index + 1} of {files.length}
          </Text>
        )}
        {next && (
          <Action
            id="file-next"
            label="Next ›"
            quiet
            onPress={() => show(next.path)}
          />
        )}
        {file && (
          <Toggle
            id="file-viewed"
            label="Viewed"
            checked={isViewed(viewedChanges, file)}
            onChange={mark}
          />
        )}
        {task.workspace && read.value?.state === "present" && (
          <Link href={fileUrl(`${task.workspace}/${path}`)} label="Open file" />
        )}
        {state.conversation && (
          <Action
            id="file-ask"
            label="Ask Claude Code"
            quiet
            onPress={() =>
              controller.prepareHandoff(task, { kind: "file", path }, content)
            }
          />
        )}
      </Box>
      {shown === "diff" && file ? (
        <FileDiffView
          taskId={task.id}
          file={file}
          diff={listedDiffs(state, task.id)?.get(path)}
        />
      ) : (
        <CurrentFile task={task} path={path} />
      )}
    </Box>
  );
}
