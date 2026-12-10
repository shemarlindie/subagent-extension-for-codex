import {
  baseMime,
  delimiterOf,
  fileFormat,
  fileSource,
  type PreviewFile,
} from "../../../../../panel/features/file-preview/file-format.ts";
import { parseDelimited } from "../../../../../panel/features/file-preview/table/delimited-format.ts";
import { Code, Image, Markdown } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { surfaceElements, view } from "../../ui/view.ts";

/** The most table rows one drawing shows. */
const TABLE_ROWS = 200;

/** How tall a picture draws, in rows. */
const IMAGE_ROWS = 20;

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

/** A picture where the surface has one, or what it shows. */
function Picture({ file }: { file: PreviewFile }) {
  const { event } = view();
  const { Svg } = surfaceElements();
  const mime = baseMime(file);

  if (mime === "image/svg+xml" && Svg) {
    return <Svg source={file.content} alt={file.path} />;
  }

  if (mime === "image/png") {
    return (
      <Image
        source={{ png: file.content.trim() }}
        columns={Math.min(80, event.props.bodyColumns)}
        rows={IMAGE_ROWS}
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
