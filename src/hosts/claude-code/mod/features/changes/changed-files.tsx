import {
  changedFileTree,
  type TreeNode,
} from "../../../../../panel/features/changes/changed-file-tree-nodes.ts";
import {
  listedDiffs,
  opensByDefault,
} from "../../../../../panel/features/changes/changed-files.ts";
import { COMMAND_NOTE } from "../../../../../panel/features/changes/changes-text.ts";
import type { ListedChange } from "../../../../../panel/features/changes/types.ts";
import {
  changedSinceViewed,
  isViewed,
  markViewed,
} from "../../../../../panel/features/changes/viewed-files.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { clipMiddle } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { FileDiffView } from "./file-diff.tsx";

/** The columns a file row's marks, gaps and preview button take. */
const ROW_CHROME = 18;

const fileKey = (path: string) => `changed-file:${path}`;

/** "+12 −3", in the diff's colors. */
const Counts = ({ additions, deletions }: ListedChange) => (
  <Text>
    <Text color="success">+{additions}</Text>{" "}
    <Text color="error">−{deletions}</Text>
  </Text>
);

type FileProps = { task: Task; file: ListedChange; openByDefault: boolean };

/** One changed file: its diff, a preview and whether the reader viewed it. */
function ChangedFile({ task, file, openByDefault }: FileProps) {
  const { controller, state, host, event } = view();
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

  const counts = `+${file.additions} −${file.deletions}`;

  const room =
    event.props.bodyColumns - ROW_CHROME - [counts, ...notes].join(" ").length;

  return (
    <Box key={fileKey(path)} flexDirection="column">
      <Box columnGap={1}>
        <Button
          key={`file-viewed-${path}`}
          label={viewed ? "[x]" : "[ ]"}
          plain
          onPress={() => {
            markViewed(controller, task.id, file, !viewed);
            host.redraw();
          }}
        />
        <Button key={`file-${path}`} label={path} plain onPress={toggle}>
          <Text dimColor={viewed}>
            {open ? "▾" : "▸"} {clipMiddle(path, room)}
          </Text>
        </Button>
        <Counts {...file} />
        {notes.map((note) => (
          <Text dimColor>{note}</Text>
        ))}
        <Action
          id={`file-preview-${path}`}
          label="Preview"
          quiet
          onPress={() => controller.open({ kind: "file", task, path })}
        />
      </Box>
      {open && (
        <Box flexDirection="column" paddingLeft={2}>
          {file.source === "command" && <Help>{COMMAND_NOTE}</Help>}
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
            <Text dimColor>
              {"  ".repeat(depth)}
              {node.name}/
            </Text>
            <FileTree task={task} nodes={node.children} depth={depth + 1} />
          </Box>
        ) : (
          <Button
            key={`tree-${node.file.path}`}
            label={node.name}
            plain
            onPress={async () => {
              reading.changes.open.set(node.file.path, true);
              host.redraw();
              await host.scrollTo({ key: fileKey(node.file.path) });
            }}
          >
            <Text>
              {"  ".repeat(depth)}
              {isViewed(viewedChanges, node.file) ? "✓" : " "} {node.name}{" "}
              <Counts {...node.file} />
            </Text>
          </Button>
        ),
      )}
    </Box>
  );
}

type ChangedFilesProps = { task: Task; files: ListedChange[] };

/** Every changed file in Git's order, each opening in place. */
export const ChangedFiles = ({ task, files }: ChangedFilesProps) => (
  <Box flexDirection="column">
    {files.length > 1 && (
      <Disclosure
        id={`file-tree:${task.id}`}
        title="Files"
        detail={String(files.length)}
        content={() => <FileTree task={task} nodes={changedFileTree(files)} />}
      />
    )}
    {files.map((file, index) => (
      <ChangedFile
        task={task}
        file={file}
        openByDefault={opensByDefault(files.length, index)}
      />
    ))}
  </Box>
);
