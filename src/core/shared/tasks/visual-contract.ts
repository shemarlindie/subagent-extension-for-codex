/** The file types a visual can be. */
export type VisualType =
  "text/html" | "image/svg+xml" | "image/png" | "image/jpeg";

/** A visual the worker showed in Chat, or a new version that replaces one. */
export interface FileVisualPayload {
  /** The visual's number in its task. A new version keeps the number. */
  visual: number;
  title: string;
  /** The version's file in the task's `visuals/published` folder. */
  file: string;
  mime_type: VisualType;
  bytes: number;
}

/** A visual from before visuals were files, which Chat no longer shows. */
export interface InlineVisualPayload {
  visual: number;
  title: string;
  /** The visual's SVG or HTML. */
  code: string;
}

export type AgentVisualPayload = FileVisualPayload | InlineVisualPayload;
