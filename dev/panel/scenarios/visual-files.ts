// Published visual versions and their files, which the fixture service stores so
// the panel can read them.
import type { FileVisualPayload } from "../../../src/core/shared/tasks/visual-contract.ts";
import {
  isImageVisual,
  visualExtensions,
} from "../../../src/core/shared/tasks/visual.ts";

/**
 * Each published version's content by `<task id>/<file>`. Images are base64. A
 * version left out has no file, as if removed by hand.
 */
export const previewVisualFiles = new Map<string, string>();

/** A small PNG bar chart. */
export const sparklinePng =
  "iVBORw0KGgoAAAANSUhEUgAAAHgAAABACAYAAADRTbMSAAAAu0lEQVR42u3csQ0EIQxFQZqhMnpykxQBEjkBGZh50qZfOs8mm1wpkiRJWtXWx+njaoAFWIAFWIABA058SMCAAQMWYMCAAQMGDDgB8K1bgAEDBgwYMGDAgAEDvhL4h+9NwIABAwYMGDBgwIABpwf+4Y0EDBgwYMCAAQMGDBgwYD8esEMCdkjAtgDbAmwLsC3AgB0SsEMChgLYFmBbgG0BtgUYsEMCdkjAtgDbAmzLf3RoU0QMT97HGy693ARowPtyEK1B9QAAAABJRU5ErkJggg==";

/**
 * A version's `agent.visual` payload, keeping its content for the fixture
 * service. Without content, its file is missing.
 */
export function fileVisual(
  taskId: string,
  visual: number,
  title: string,
  file: string,
  content?: string,
) {
  const mime_type = visualExtensions[file.slice(file.lastIndexOf("."))];
  if (!mime_type) throw new Error(`${file} isn't a visual's file.`);
  const payload = { visual, title, file, mime_type, bytes: 0 };
  if (content === undefined) return payload satisfies FileVisualPayload;
  previewVisualFiles.set(`${taskId}/${file}`, content);

  payload.bytes = isImageVisual(mime_type)
    ? atob(content).length
    : new TextEncoder().encode(content).length;

  return payload satisfies FileVisualPayload;
}
