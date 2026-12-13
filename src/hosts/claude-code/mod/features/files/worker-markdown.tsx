import { linkCitations } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import {
  linkedFilePath,
  linkKind,
} from "../../../../../panel/features/file-preview/markdown/link-kind.ts";
import { Markdown } from "../../ui/elements.ts";

/** An inline link's target, without a title. */
const LINK_TARGET = /\]\(([^()\s]+)\)/g;

/** A file URL for surfaces that support local links. */
export const fileUrl = (path: string) =>
  `file://${encodeURI(path.replaceAll("\\", "/")).replace(/[?#()]/g, encodeURIComponent)}`;

/** Points file links at the task's workspace, since surfaces open only URLs. */
function linkFiles(text: string, folder: string | undefined) {
  return linkCitations(text).replace(LINK_TARGET, (link, target: string) => {
    if (linkKind(target) !== "file") return link;
    const path = linkedFilePath(target);
    if (!path) return link;
    if (path.startsWith("/")) return `](${fileUrl(path)})`;

    return folder ? `](${fileUrl(`${folder}/${path}`)})` : link;
  });
}

type WorkerMarkdownProps = {
  text: string;
  dim?: boolean;
  /** Where the text's relative file links start. */
  folder?: string;
};

/** Resolves relative file references in worker Markdown. */
export const WorkerMarkdown = ({
  text,
  folder,
  dim = false,
}: WorkerMarkdownProps) => (
  <Markdown text={linkFiles(text, folder)} dimColor={dim} />
);
