import {
  changedFileTree,
  type TreeNode,
} from "../../../../../panel/features/changes/changed-file-tree-nodes.ts";
import {
  listedDiffs,
  opensByDefault,
} from "../../../../../panel/features/changes/changed-files.ts";
import type { ListedChange } from "../../../../../panel/features/changes/types.ts";
import {
  changedSinceViewed,
  isViewed,
  markViewed,
} from "../../../../../panel/features/changes/viewed-files.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { IconAction } from "../../ui/action.tsx";
import { Disclosure, disclosureLabel } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { isRoomy, view } from "../../ui/view.ts";
import { FileDiffView } from "./file-diff.tsx";

const fileKey = (path: string) => `changed-file:${path}`;

/** "+12 −3", in the diff's colors. */
const Counts = ({ additions, deletions }: ListedChange) => (
  <Box columnGap={0.7} flexShrink={0}>
    <Text color="success" size="footnote" tabular>
      +{additions}
    </Text>
    <Text color="error" size="footnote" tabular>
      −{deletions}
    </Text>
  </Box>
);

/** How much sooner a folder is cut than its file's name. */
const FOLDER_SHRINK = 100;

/** A file's name, then the folder it is in, which is cut first. */
function FilePath({ path, dim }: { path: string; dim: boolean }) {
  const split = path.lastIndexOf("/") + 1;

  return (
    <Box columnGap={1} alignItems="center" flexShrink={1}>
      <Box flexShrink={1}>
        <Text dimColor={dim} wrap="truncate-middle">
          {path.slice(split)}
        </Text>
      </Box>
      {split > 0 && (
        <Box flexShrink={FOLDER_SHRINK}>
          <Text dimColor size="footnote" wrap="truncate-middle">
            {path.slice(0, split - 1)}
          </Text>
        </Box>
      )}
    </Box>
  );
}

type FileProps = { task: Task; file: ListedChange; openByDefault: boolean };

/** One changed file: its diff, a preview and whether the reader viewed it. */
function ChangedFile({ task, file, openByDefault }: FileProps) {
  const { controller, state, host } = view();
  const { viewedChanges, reading } = controller.session.get("task", task.id);
  const { path } = file;
  const viewed = isViewed(viewedChanges, file);

  const open =
    reading.changes.open.get(path) ??
    (changedSinceViewed(viewedChanges, file) || (openByDefault && !viewed));

  const toggle = () => {
    reading.changes.open.set(path, !open);
    host.redraw();
  };

  const notes = [
    file.status !== "modified" && file.status,
    file.source === "command" && "command",
  ].filter((note) => typeof note === "string");

  return (
    <Box key={fileKey(path)} flexDirection="column">
      <Box alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <RowButton
            id={`file-${path}`}
            label={disclosureLabel(path, open)}
            onPress={toggle}
          >
            <Marked
              mark={<Icon name={open ? "open" : "closed"} size={9} dim />}
            >
              <FilePath path={path} dim={viewed} />
            </Marked>
            {notes.slice(0, isRoomy() ? notes.length : 1).map((note) => (
              <Help>{note}</Help>
            ))}
            <Counts {...file} />
          </RowButton>
        </Box>
        <IconAction
          id={`file-preview-${path}`}
          icon="preview"
          iconSize={14}
          label="Preview"
          onPress={() => controller.open({ kind: "file", task, path })}
        />
        <IconAction
          id={`file-viewed-${path}`}
          icon={viewed ? "checkbox-on" : "checkbox-off"}
          label={viewed ? "Viewed" : "Mark viewed"}
          onPress={() => {
            markViewed(controller, task.id, file, !viewed);
            host.redraw();
          }}
        />
      </Box>
      {open && (
        <Box flexDirection="column" gap="xs" paddingBottom="sm">
          <FileDiffView
            taskId={task.id}
            file={file}
            diff={listedDiffs(state, task.id)?.get(path)}
          />
        </Box>
      )}
    </Box>
  );
}

/** The columns each folder moves its files in. */
const TREE_INDENT = 2;

type TreeProps = { task: Task; nodes: TreeNode[]; depth?: number };

/** The changed files by folder. Pressing one opens it below. */
function FileTree({ task, nodes, depth = 0 }: TreeProps) {
  const { controller, host } = view();
  const { viewedChanges, reading } = controller.session.get("task", task.id);

  return (
    <Box flexDirection="column">
      {nodes.map((node) =>
        node.kind === "directory" ? (
          <Box flexDirection="column">
            <Box paddingX="xs" paddingY="xs">
              <Box paddingLeft={depth * TREE_INDENT}>
                <Help>{node.name}/</Help>
              </Box>
            </Box>
            <FileTree task={task} nodes={node.children} depth={depth + 1} />
          </Box>
        ) : (
          <RowButton
            id={`tree-${node.file.path}`}
            label={node.name}
            onPress={async () => {
              reading.changes.open.set(node.file.path, true);
              host.redraw();
              await host.scrollTo({ key: fileKey(node.file.path) });
            }}
          >
            <Box flexGrow={1} flexShrink={1} paddingLeft={depth * TREE_INDENT}>
              <Text
                wrap="truncate-middle"
                dimColor={isViewed(viewedChanges, node.file)}
              >
                {node.name}
              </Text>
            </Box>
            <Counts {...node.file} />
          </RowButton>
        ),
      )}
    </Box>
  );
}

type ChangedFilesProps = { task: Task; files: ListedChange[] };

/** Every changed file in Git's order, each opening in place. */
export const ChangedFiles = ({ task, files }: ChangedFilesProps) => (
  <Box flexDirection="column" gap="xs">
    {files.length > 1 && (
      <Disclosure
        id={`file-tree:${task.id}`}
        title="File tree"
        quiet
        rows
        content={() => <FileTree task={task} nodes={changedFileTree(files)} />}
      />
    )}
    <Box flexDirection="column">
      {files.map((file, index) => (
        <ChangedFile
          task={task}
          file={file}
          openByDefault={opensByDefault(files.length, index)}
        />
      ))}
    </Box>
  </Box>
);
