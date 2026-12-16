import type { FilePage } from "../attachments/model.ts";
import type { ViewedImage, VisualType } from "./visual-contract.ts";

/** A visual's type by its file's extension. */
export const visualExtensions: Record<string, VisualType> = {
  ".html": "text/html",
  ".htm": "text/html",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/** The type of a file in a task's `visuals/published` folder. */
export type PublishedType = VisualType | ViewedImage["mime_type"];

/** Raster types show as images, and HTML and SVG in a frame. */
export const isImageVisual = (type: PublishedType) =>
  type !== "text/html" && type !== "image/svg+xml";

/**
 * A page of a published visual or viewed image, as `app_get_visual` returns it,
 * with the file's absolute path for hosts that open files.
 */
export type VisualPage = FilePage & { mime_type: PublishedType; path: string };

/** The id of a visual's Chat item and conversation message. */
export const visualId = (visual: number) => `visual_${visual}`;

/** What the conversation shows the parent in place of a visual. */
export const visualPlaceholder = (visual: number, title: string) =>
  `[Visual ${visual} shown in the panel: ${title}]`;

/**
 * The CSS variables a visual can use, which show_visual's description names
 * and the panel's theme sets.
 */
export const visualTokens = [
  "--text",
  "--muted",
  "--background",
  "--surface",
  "--border",
  "--accent",
  "--success",
  "--warning",
  "--danger",
  "--fill",
  "--radius",
  "--font-mono",
] as const;

export type VisualToken = (typeof visualTokens)[number];

/** How many categorical colors a visual gets, as `--series-1` and up. */
export const VISUAL_SERIES_COUNT = 8;
