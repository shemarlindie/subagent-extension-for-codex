// Published visual versions and their files, which the fixture service stores so
// the panel can read them.
import type {
  FileVisualPayload,
  ViewedImage,
} from "../../../src/core/shared/tasks/visual-contract.ts";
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

/** The versions published so far, by `<task id>/<visual>`. */
const versions = new Map<string, number>();
let published = 0;

/** A fixed UUID for the next published file. */
function publishedId() {
  published += 1;

  return `00000000-0000-4000-8000-${String(published).padStart(12, "0")}`;
}

/**
 * A version's `agent.visual` payload for a staged file, keeping its content
 * for the fixture service. Its file is named as the service names it, with a
 * fixed UUID. Without content, its file is missing.
 */
export function fileVisual(
  taskId: string,
  visual: number,
  title: string,
  source: string,
  content?: string,
) {
  const dot = source.lastIndexOf(".");
  const extension = source.slice(dot);
  const mime_type = visualExtensions[extension];
  if (!mime_type) throw new Error(`${source} isn't a visual's file.`);

  const key = `${taskId}/${visual}`;
  const version = (versions.get(key) ?? 0) + 1;
  versions.set(key, version);
  const file = `${source.slice(0, dot)}--v${version}--${publishedId()}${extension}`;
  const payload = { visual, title, file, mime_type, bytes: 0 };
  if (content === undefined) return payload satisfies FileVisualPayload;
  previewVisualFiles.set(`${taskId}/${file}`, content);

  payload.bytes = isImageVisual(mime_type)
    ? atob(content).length
    : new TextEncoder().encode(content).length;

  return payload satisfies FileVisualPayload;
}

/**
 * The copy of a PNG image a worker viewed, keeping its content for the fixture
 * service. Without content, its file is missing.
 */
export function viewedImage(
  taskId: string,
  source: string,
  content?: string,
): ViewedImage {
  const file = `${source.replace(/\.png$/, "")}--${publishedId()}.png`;
  if (content) previewVisualFiles.set(`${taskId}/${file}`, content);

  return {
    name: source,
    file,
    mime_type: "image/png",
    bytes: content ? atob(content).length : 0,
  };
}
