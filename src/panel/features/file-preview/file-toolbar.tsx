import type { ReactNode } from "react";

import { formatBytes } from "../../shared/utils/format.ts";
import { FileBadge } from "./file-badge.tsx";
import { fileName, formatName, type FileFormat } from "./file-format.ts";

type FileToolbarProps = {
  path: string;
  format: FileFormat;
  /** Without file contents, only the name and badge are known. */
  bytes?: number;
  /** The view switcher, actions and progress after the file's name. */
  children?: ReactNode;
};

/** A file's badge, name, format and size, above its viewer. */
export function FileToolbar({
  path,
  format,
  bytes,
  children,
}: FileToolbarProps) {
  return (
    <div className="file-preview-toolbar">
      <FileBadge path={path} format={format} />
      <span className="file-meta">
        <span className="file-name text-ellipsis">{fileName(path)}</span>
        {bytes !== undefined && (
          <>
            <span>{formatName(format)}</span>
            <span>{formatBytes(bytes)}</span>
          </>
        )}
      </span>
      {children}
    </div>
  );
}
