import { linkCitations } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import {
  linkedFilePath,
  linkKind,
} from "../../../../../panel/features/file-preview/markdown/link-kind.ts";
import { Markdown } from "../../ui/elements.ts";

/** An inline link's target, without a title. */
const LINK_TARGET = /\]\(([^()\s]+)\)/g;

/** The file's address for the surface to open. */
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
  /** Where the text's relative file links start. */
  folder?: string;
};

/** Markdown from an agent, with links to files that open. */
export const WorkerMarkdown = ({ text, folder }: WorkerMarkdownProps) => (
  <Markdown text={linkFiles(text, folder)} />
);
