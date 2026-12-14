import {
  base64Bytes,
  baseMime,
  delimiterOf,
  fileFormat,
  fileSource,
  type PreviewFile,
} from "../../../../../panel/features/file-preview/file-format.ts";
import { parseDelimited } from "../../../../../panel/features/file-preview/table/delimited-format.ts";
import { Code, Image, Markdown, Svg } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { contentColumns, isTerminal, reservePng } from "../../ui/view.ts";
import { themedSvg } from "./themed-svg.ts";

/** The most table rows one drawing shows. */
const TABLE_ROWS = 200;

/** How tall a picture can draw, in rows. */
const IMAGE_ROWS = 20;

/** A character cell's width over its height. */
const CELL_SHAPE = 0.42;

/** Lines past this stay in the file, so one preview can't fill the pane. */
const SOURCE_CHARS = 40_000;

const cell = (text: string) =>
  text.replaceAll("|", "\\|").replace(/\s*\n\s*/g, " ");

/** A delimited file as a Markdown table, which every surface draws. */
function markdownTable(file: PreviewFile) {
  const [head = [], ...rows] = parseDelimited(file.content, delimiterOf(file));
  const line = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;

  return [
    line(head),
    line(head.map(() => "---")),
    ...rows.slice(0, TABLE_ROWS).map(line),
  ].join("\n");
}

/** Rows that fit a PNG's shape across the page, from the size in its header. */
function pngRows(png: string, columns: number) {
  const header = atob(png.slice(0, 32));

  const size = (offset: number) =>
    [0, 1, 2, 3].reduce(
      (total, index) => total * 256 + header.charCodeAt(offset + index),
      0,
    );

  const rows = (columns * CELL_SHAPE * size(20)) / size(16);

  return Math.max(1, Math.min(IMAGE_ROWS, Math.ceil(rows)));
}

/** Only fetch image content that the current surface can draw. */
export const canDrawImage = (mime: string | undefined) =>
  mime === "image/png" || (mime === "image/svg+xml" && !isTerminal());

/** A picture where the surface has one, or what it shows. */
function Picture({ file }: { file: PreviewFile }) {
  const mime = baseMime(file);

  if (mime === "image/svg+xml" && !isTerminal()) {
    const source = themedSvg(file.content);

    if (source.length <= 131_072) {
      return <Svg source={source} alt={file.path} />;
    }

    return <Help>This SVG is too large to preview.</Help>;
  }

  if (mime === "image/png") {
    if (!reservePng(base64Bytes(file.content))) {
      return <Help>This image exceeds the pane’s preview limit.</Help>;
    }

    const png = file.content.trim();
    const columns = Math.min(80, contentColumns());

    return (
      <Image
        source={{ png }}
        columns={columns}
        rows={pngRows(png, columns)}
        alt={file.path}
      />
    );
  }

  return <Help>Open the file to see this image.</Help>;
}

/** A file's contents in the best form the surface can draw. */
export function FileView({ file }: { file: PreviewFile }) {
  const format = fileFormat(file);

  if (format === "document") return <Help>Open the file to read it.</Help>;
  if (format === "image") return <Picture file={file} />;
  if (format === "markdown") return <Markdown text={file.content} />;
  if (format === "csv") return <Markdown text={markdownTable(file)} />;

  if (format === "diff") return <Code source={file.content} format="diff" />;
  const { code, language, startLine = 1 } = fileSource(file);

  return (
    <Code
      source={code.slice(0, SOURCE_CHARS)}
      startLine={startLine}
      {...(language ? { language } : {})}
    />
  );
}
