import { useContext, type ComponentProps } from "react";

import { FileCitationContext } from "./file-link-context.ts";
import { FileLink } from "./file-link.tsx";

type MarkdownCitationProps = ComponentProps<"cite"> & { "data-path"?: string };

/** A file citation, which opens its path where the view provides an opener. */
export function MarkdownCitation({
  "data-path": path,
  children,
}: MarkdownCitationProps) {
  const openFile = useContext(FileCitationContext);

  if (path && openFile) {
    return (
      <FileLink path={path} openFile={openFile}>
        {children}
      </FileLink>
    );
  }

  return (
    <span className="markdown-link-text" title={path}>
      {children}
    </span>
  );
}
