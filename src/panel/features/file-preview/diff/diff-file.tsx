import {
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";

import { LazyBlock } from "../../../shared/components/lazy-block/lazy-block.tsx";
import { useAnimatedHeight } from "../../../shared/components/motion/use-animated-height.ts";
import { chunks } from "../../../shared/utils/chunks.ts";
import { pathLanguage } from "../file-format.ts";
import { highlightLine } from "../highlight.ts";
import { Progress } from "../progress.tsx";
import {
  diffPath,
  diffRows,
  type DiffRow,
  type ParsedDiffFile,
} from "./diff-format.ts";
import { DiffStat } from "./diff-stat.tsx";

/** Rows per lazily mounted block. */
const BLOCK_ROWS = 200;
/** A diff row's height before it is measured: 11px text at 1.6 line height. */
const ROW_HEIGHT = 17.6;

/** The sign shown before each line of a diff. */
const DIFF_SIGNS: Record<"add" | "del" | "normal", string> = {
  add: "+",
  del: "−",
  normal: " ",
};

type DiffFileProps = {
  file: ParsedDiffFile;
  initiallyOpen: boolean;
  /** Controls whether the file is open; it otherwise keeps its own state. */
  open?: boolean;
  /** Shown instead of rows when the file has none. */
  emptyNote?: string;
  /** A tag after the file's path, such as its state. */
  tag?: string;
  /** Shown above the rows while the file is open. */
  note?: string;
  /** Shown in place of the rows while the file is open, such as while they load. */
  placeholder?: ReactNode;
  /** Buttons in the file's header; using them doesn't toggle the file. */
  actions?: ReactNode;
  /** Called when the reader opens or closes the file. */
  onOpenChange?: (open: boolean) => void;
  /** Called after deferred rows mount, so a caller can position the reader. */
  onContentReady?: () => void;
  /** Data attributes for the file's section, such as an identifying key. */
  [data: `data-${string}`]: string | undefined;
};

export function DiffFile({
  file,
  initiallyOpen,
  open: controlledOpen,
  emptyNote = "No content changes",
  tag,
  note,
  placeholder,
  actions,
  onOpenChange,
  onContentReady,
  ...data
}: DiffFileProps) {
  const [ownOpen, setOpen] = useState(initiallyOpen);
  const open = controlledOpen ?? ownOpen;
  const deferredOpen = useDeferredValue(open);
  const renderRows = open && deferredOpen && !placeholder;
  const language = pathLanguage(diffPath(file));
  const body = useRef<HTMLDivElement>(null);

  // The rows can be taller than the placeholder or progress before them, as
  // when lines wrap, so files below ease to the new height instead of jumping.
  useAnimatedHeight(body, renderRows);

  const renamed =
    file.from && file.to && file.from !== file.to && !file.new && !file.deleted;

  useLayoutEffect(() => {
    if (renderRows) onContentReady?.();
  }, [onContentReady, renderRows]);

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const details = event.currentTarget;

    // A file that renders open also fires toggle; only report a change.
    if (details.open !== open) {
      setOpen(details.open);
      onOpenChange?.(details.open);
    }

    // Collapsing from a header stuck at the top would leave the file above
    // the view; bring it back.
    if (!details.open) details.scrollIntoView({ block: "nearest" });
  }

  return (
    <details
      {...data}
      className="diff-file"
      open={open}
      onToggle={handleToggle}
    >
      <summary>
        <span className="diff-path">
          {renamed ? `${file.from} → ${file.to}` : diffPath(file)}
        </span>
        {file.new && <span className="diff-tag">new</span>}
        {file.deleted && <span className="diff-tag">deleted</span>}
        {tag && <span className="diff-tag">{tag}</span>}
        <DiffStat additions={file.additions} deletions={file.deletions} />
        {actions && (
          // A click in the summary would also open or close the file.
          <span
            className="diff-actions"
            onClick={(event) => event.preventDefault()}
          >
            {actions}
          </span>
        )}
      </summary>
      {/* A collapsed file unmounts its rows. */}
      {open && (
        <div ref={body}>
          {note && <p className="help diff-file-note">{note}</p>}
          {placeholder ??
            (deferredOpen ? (
              <DiffRows file={file} language={language} emptyNote={emptyNote} />
            ) : (
              <Progress
                label={`Rendering ${diffPath(file)}`}
                className="diff-progress"
              />
            ))}
        </div>
      )}
    </details>
  );
}

type DiffRowsProps = {
  file: ParsedDiffFile;
  language?: string;
  emptyNote: string;
};

/** A file's rows in blocks; only blocks near the visible area mount. */
function DiffRows({ file, language, emptyNote }: DiffRowsProps) {
  const blocks = useMemo(() => chunks(diffRows(file), BLOCK_ROWS), [file]);

  return (
    <div className="diff-table hljs">
      {blocks.length === 0 && <p className="help diff-empty">{emptyNote}</p>}
      {blocks.map((rows, blockIndex) => (
        <LazyBlock
          key={blockIndex}
          eager={blockIndex === 0}
          estimate={rows.length * ROW_HEIGHT}
        >
          {rows.map((row, index) => renderDiffRow(row, index, language))}
        </LazyBlock>
      ))}
    </div>
  );
}

/** A hunk header, a note, or a line of code, keyed by its position in the file. */
function renderDiffRow(row: DiffRow, index: number, language?: string) {
  if (row.kind === "hunk") {
    return (
      <div className="diff-hunk" key={index}>
        {row.content}
      </div>
    );
  }

  if (row.kind === "note") {
    return (
      <div className="diff-note" key={index}>
        {row.content}
      </div>
    );
  }

  return (
    <div className={`diff-row ${row.type}`} key={index}>
      <span className="line-number" aria-hidden>
        {row.oldLine ?? ""}
      </span>
      <span className="line-number" aria-hidden>
        {row.newLine ?? ""}
      </span>
      <span className="diff-sign" aria-hidden>
        {DIFF_SIGNS[row.type]}
      </span>
      <code
        dangerouslySetInnerHTML={{
          __html: highlightLine(row.text, language) || " ",
        }}
      />
    </div>
  );
}
