import type { ListedChange } from "../../../../../panel/features/changes/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { contentColumns, view } from "../../ui/view.ts";

/** The pane width from which a file's folder fits before its name on one line. */
const WIDE_COLUMNS = 75;

/** How many files show before the reader asks for more, which bounds the drawing. */
const SHOWN_FILES = 200;

type LineCounts = Pick<ListedChange, "additions" | "deletions">;

/** "+12" and "−3", each blank without lines. */
const countLabels = ({ additions, deletions }: LineCounts) => [
  additions ? `+${additions}` : "",
  deletions ? `−${deletions}` : "",
];

/** "1 file" or "3 files". */
export const fileCount = (files: number) =>
  `${files} ${files === 1 ? "file" : "files"}`;

/** A file and its line counts on one line of a message: "src/a.ts +12 −3". */
export const fileLine = (file: ListedChange) =>
  [file.path, ...countLabels(file)].filter(Boolean).join(" ");

/**
 * The cells each count column takes. The totals hold the longest labels, and
 * the spare cell absorbs signs wider than a digit on graphical surfaces.
 */
export const countWidth = (totals: LineCounts) =>
  Math.max(...countLabels(totals).map((label) => label.length)) + 1;

type ChangeSummaryProps = LineCounts & { files: number };

/** Colored line counts, then the file count: "+12 −3 2 files". */
export const ChangeSummary = ({ files, ...counts }: ChangeSummaryProps) => (
  <Box columnGap="sm">
    {countLabels(counts).map(
      (label, index) =>
        label && (
          <Text size="footnote" tabular color={index ? "error" : "success"}>
            {label}
          </Text>
        ),
    )}
    <Text size="footnote" dimColor>
      {fileCount(files)}
    </Text>
  </Box>
);

type CountsProps = { counts: LineCounts; width: number };

/** Additions and deletions in right-aligned columns that line up down the list. */
export const Counts = ({ counts, width }: CountsProps) => (
  <Box columnGap={1} flexShrink={0}>
    {countLabels(counts).map((label, index) => (
      <Box width={width} justifyContent="flex-end">
        <Text tabular weight="medium" color={index ? "error" : "success"}>
          {label}
        </Text>
      </Box>
    ))}
  </Box>
);

/** How much sooner a wide row cuts the folder than the file's name. */
const FOLDER_SHRINK = 100;

type FileRowProps = { file: ListedChange; wide: boolean; width: number };

/** A file's name and folder, on one line when wide or stacked when narrow. */
function FileRow({ file, wide, width }: FileRowProps) {
  const split = file.path.lastIndexOf("/") + 1;
  const folder = file.path.slice(0, split);
  const name = file.path.slice(split);

  return (
    <Box columnGap={1} alignItems="center" paddingY="xs">
      <Marked mark={<Icon name="code" dim />}>
        {wide ? (
          <Box flexShrink={1}>
            {folder && (
              <Box flexShrink={FOLDER_SHRINK}>
                <Text dimColor wrap="truncate-middle">
                  {folder}
                </Text>
              </Box>
            )}
            <Box flexShrink={1}>
              <Text weight="medium" wrap="truncate-middle">
                {name}
              </Text>
            </Box>
          </Box>
        ) : (
          <Box flexDirection="column" flexShrink={1}>
            <Text weight="medium" wrap="truncate-middle">
              {name}
            </Text>
            {folder && (
              <Text dimColor size="footnote" wrap="truncate-middle">
                {folder}
              </Text>
            )}
          </Box>
        )}
      </Marked>
      {file.incomplete ? (
        <Box flexShrink={0}>
          <Help>Not recorded</Help>
        </Box>
      ) : (
        <Counts counts={file} width={width} />
      )}
    </Box>
  );
}

type FileListProps = {
  /** Keeps how many files show apart for each list. */
  id: string;
  files: ListedChange[];
  ask: ((file: ListedChange) => void) | undefined;
  width: number;
};

/** Changed files in Git order. Each opens its own review draft. */
export function FileList({ id, files, width, ask }: FileListProps) {
  const { local } = view();
  const key = `page:changes-shown:${id}`;
  const shown = local.get(key, SHOWN_FILES);
  const wide = contentColumns() >= WIDE_COLUMNS;

  return (
    <Box flexDirection="column">
      {files.slice(0, shown).map((file) => {
        const row = <FileRow file={file} wide={wide} width={width} />;

        return ask ? (
          <RowButton
            id={`ask-file-${file.path}`}
            label={`Ask Claude Code about ${file.path}`}
            onPress={() => ask(file)}
          >
            {row}
          </RowButton>
        ) : (
          row
        );
      })}
      {files.length > shown && (
        <Box justifyContent="center" paddingTop="xs">
          <Action
            id={key}
            label={`Show more of ${files.length} files`}
            quiet
            onPress={() => local.set(key, shown + SHOWN_FILES)}
          />
        </Box>
      )}
    </Box>
  );
}
