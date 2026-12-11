import { emptyDiffNote } from "../../../../../panel/features/changes/changes-text.ts";
import type {
  FileDiff,
  ListedChange,
} from "../../../../../panel/features/changes/types.ts";
import type { ParsedDiffFile } from "../../../../../panel/features/file-preview/diff/diff-format.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Code } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

/** How many lines of a diff show before the reader asks for more. */
const SHOWN_LINES = 400;

/** The diff as unified hunks, cut at a line count between hunks' lines. */
function hunks({ chunks }: ParsedDiffFile, limit: number) {
  const drawn: string[] = [];
  let room = limit;

  for (const { changes, oldStart, newStart } of chunks) {
    if (room <= 0) break;
    const shown = changes.slice(0, room);
    room -= shown.length;
    const marker = (text: string) => text.startsWith("\\");

    const count = (skip: "add" | "del") =>
      shown.filter(({ type, content }) => type !== skip && !marker(content))
        .length;

    // A cut hunk needs its own line counts, or the surface draws plain text.
    drawn.push(
      [
        `@@ -${oldStart},${count("add")} +${newStart},${count("del")} @@`,
        ...shown.map(({ content }) => content.replace(/\r$/, "")),
      ].join("\n"),
    );
  }

  return drawn.join("\n");
}

type FileDiffViewProps = {
  taskId: string;
  file: ListedChange;
  diff: FileDiff | undefined;
};

/** A changed file's diff, read when it first shows. */
export function FileDiffView({ taskId, file, diff }: FileDiffViewProps) {
  const { controller, local } = view();
  const key = `diff-lines:${taskId}:${file.path}`;
  const limit = local.get(key, SHOWN_LINES);
  const load = () => controller.changes.loadDiff(file.path);

  if (!diff && !file.incomplete) controller.run(load);

  if (diff?.status !== "ready" && diff?.error) {
    return (
      <Box columnGap="sm" alignItems="center">
        <Failure>{diff.error}</Failure>
        <Action
          id={`diff-retry-${file.path}`}
          label={diff.status === "loading" ? "Retrying…" : "Retry"}
          onPress={load}
        />
      </Box>
    );
  }

  if (!file.incomplete && diff?.status !== "ready") return <Loading />;
  const parsed = diff?.status === "ready" ? diff.diff : undefined;
  if (!parsed?.chunks.length) return <Help>{emptyDiffNote(file, diff)}</Help>;

  const lines = parsed.chunks.reduce(
    (total, { changes }) => total + changes.length,
    0,
  );

  return (
    <Box flexDirection="column" gap="xs">
      <Code source={hunks(parsed, limit)} format="diff" />
      {lines > limit && (
        <Box justifyContent="center">
          <Action
            id={key}
            label={`Show more of ${lines} lines`}
            onPress={() => local.set(key, limit + SHOWN_LINES)}
          />
        </Box>
      )}
    </Box>
  );
}
