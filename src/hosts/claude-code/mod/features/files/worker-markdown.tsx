import { fileName } from "../../../../../panel/features/file-preview/file-format.ts";
import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import { linkedFilePath } from "../../../../../panel/features/file-preview/markdown/link-kind.ts";
import { Markdown } from "../../ui/elements.ts";

/** Keep literal filenames out of Markdown syntax, queries and fragments. */
const markdownPath = (path: string) =>
  encodeURI(path).replace(
    /[?#()]/g,
    (char) => "%" + char.charCodeAt(0).toString(16),
  );

/** A file URL for surfaces that support local links. */
export const fileUrl = (path: string) => `file://${markdownPath(path)}`;

/** A Markdown link to a file, labeled with its name. */
export const fileLink = (path: string, href = fileUrl(path)) =>
  `[${fileName(path).replace(/[\\[\]`*_]/g, "\\$&")}](${href})`;

/** Resolve links once. Only authored links can have a line suffix. */
function linkFiles(text: string, folder?: string) {
  const target = (path: string) => {
    if (path.startsWith("/")) return fileUrl(path);

    return folder ? fileUrl(`${folder}/${path}`) : undefined;
  };

  return citationParts(text)
    .map((part) => {
      if (typeof part !== "string") {
        return fileLink(
          part.path,
          target(part.path) ?? markdownPath(part.path),
        );
      }

      return part.replace(/\]\(([^()\s]+)\)/g, (link, href: string) => {
        const path = linkedFilePath(href);
        const url = path && target(path);

        return url ? `](${url})` : link;
      });
    })
    .join("");
}

type WorkerMarkdownProps = {
  text: string;
  /** Where the text's relative file links start. */
  folder?: string;
};

/** Resolves relative file references in worker Markdown. */
export const WorkerMarkdown = ({ text, folder }: WorkerMarkdownProps) => (
  <Markdown text={linkFiles(text, folder)} />
);
