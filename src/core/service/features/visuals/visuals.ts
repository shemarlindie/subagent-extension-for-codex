import { randomUUID } from "node:crypto";
import {
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";

import { AttachmentError } from "../../../shared/attachments/attachment-error.ts";
import {
  fileMime,
  mimeExtension,
} from "../../../shared/attachments/file-type.ts";
import { ATTACHMENT_LIMITS } from "../../../shared/attachments/model.ts";
import { eventPayload } from "../../../shared/events/payload.ts";
import type { Task } from "../../../shared/tasks/model.ts";
import type {
  ViewedImage,
  VisualType,
} from "../../../shared/tasks/visual-contract.ts";
import {
  isImageVisual,
  visualExtensions,
  type PublishedType,
  type VisualPage,
} from "../../../shared/tasks/visual.ts";
import { logError, logEvent } from "../../platform/logging/logger.ts";
import { filePage } from "../attachments/attachment-page.ts";
import type { Attachments } from "../attachments/attachments.ts";
import { ReportingInputError } from "../providers/reporting/reporting-input-error.ts";
import type { Store } from "../tasks/storage/store.ts";
import type { TaskFolders } from "../tasks/storage/task-folders.ts";
import { within } from "../workspaces/workspace.ts";

const MAX_BYTES = ATTACHMENT_LIMITS.messageBytes;

const storedExtension: Record<VisualType, string> = {
  "text/html": ".html",
  "image/svg+xml": ".svg",
  "image/png": ".png",
  "image/jpeg": ".jpg",
};

/** A path's real path, or undefined when nothing is there. */
function realPath(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/**
 * The source's name without its extension, made safe for a file name. Forty
 * characters keep the whole name under the 255-byte limit.
 */
function fileStem(source: string) {
  const safe = basename(source, extname(source))
    .replace(/[^\p{L}\p{N} ._-]+/gu, "-")
    // A leading dot would hide the file.
    .replace(/^[\s.]+/, "");

  return [...safe].slice(0, 40).join("").trim() || "visual";
}

/** A regular file's bytes, within the size limit. */
function readSource(source: string) {
  const info = statSync(source);

  if (!info.isFile()) {
    throw new ReportingInputError(`${basename(source)} isn't a file.`);
  }

  if (info.size > MAX_BYTES) {
    throw new ReportingInputError(
      `The file is over the ${MAX_BYTES / 1024 / 1024} MB limit.`,
    );
  }

  return readFileSync(source);
}

const isViewedType = (type?: string): type is ViewedImage["mime_type"] =>
  type !== undefined &&
  ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(type);

/** Whether the bytes are what their type says: a whole image, or UTF-8 text. */
const validContent = (bytes: Buffer, type: PublishedType, name: string) =>
  fileMime(bytes, name) === (isImageVisual(type) ? type : undefined);

// The task data subfolders that hold the worker's files and shown copies.
const STAGING = ["visuals", "staging"];
const PUBLISHED = ["visuals", "published"];

/**
 * The visuals workers show, as files in their task's data folder. The worker
 * writes a file to `visuals/staging`, and showing it copies it to
 * `visuals/published`, which only the service writes, so a published version
 * never changes. Each version's `agent.visual` event records its file. Copies
 * of images a worker viewed go there too, recorded by the view's tool event.
 */
export class Visuals {
  constructor(
    private store: Store,
    private tasks: TaskFolders,
  ) {}

  /** The task's visual folders, by their real paths. */
  folders(taskId: string) {
    return {
      staging: this.tasks.folder(taskId, ...STAGING),
      published: this.tasks.folder(taskId, ...PUBLISHED),
    };
  }

  /**
   * Creates the task's staging folder, so the worker can stage files. The
   * published folder comes with the first visual shown.
   */
  prepare(taskId: string) {
    this.tasks.create(taskId, ...STAGING);

    return this.folders(taskId);
  }

  /** Removes the task's staged files. Published versions stay. */
  discardStaged(taskId: string) {
    rmSync(this.folders(taskId).staging, { recursive: true, force: true });
  }

  /** A published version's file. */
  path(taskId: string, file: string) {
    return join(this.folders(taskId).published, file);
  }

  /**
   * Shows the file at `path` in the task's staging folder, where a relative
   * path resolves. See `show`.
   */
  showStaged(t: Task, title: string, path: string, replaces?: number) {
    const { staging } = this.folders(t.id);
    const root = realPath(staging);
    const source = realPath(resolve(staging, path));

    if (!source) throw new ReportingInputError(`There is no file at ${path}.`);

    if (!root || !within(root, source)) {
      throw new ReportingInputError(
        `The file must be in ${staging}. Write it there, then show it.`,
      );
    }

    return this.show(t, title, source, replaces);
  }

  /**
   * Shows an HTML, SVG, PNG or JPEG file in Chat and returns the visual's
   * number. It copies the file to `visuals/published` and records it. With
   * `replaces`, the new version takes that visual's place and number. Throws
   * for another type, a file over the attachment limit or a number the task
   * hasn't shown.
   */
  show(t: Task, title: string, source: string, replaces?: number) {
    const shownBefore = t.visuals ?? 0;

    if (
      replaces !== undefined &&
      (!Number.isInteger(replaces) || replaces < 1 || replaces > shownBefore)
    ) {
      throw new ReportingInputError(
        shownBefore
          ? `There is no visual ${replaces}. This task has shown visuals 1 to ${shownBefore}.`
          : `There is no visual ${replaces}. This task hasn't shown any visuals yet.`,
      );
    }

    const type = visualExtensions[extname(source).toLowerCase()];

    if (!type) {
      throw new ReportingInputError(
        "A visual must be an .html, .svg, .png or .jpg file.",
      );
    }

    const bytes = readSource(source);

    if (!validContent(bytes, type, source)) {
      throw new ReportingInputError(
        isImageVisual(type)
          ? `The file isn't a whole ${type === "image/png" ? "PNG" : "JPEG"} image.`
          : "The file isn't UTF-8 text.",
      );
    }

    const visual = replaces ?? shownBefore + 1;
    // The version label is for people browsing the folder. The UUID keeps
    // each file new, even when another version's file is gone.
    const version = this.store.visualVersions(t.id, visual) + 1;
    const file = `${fileStem(source)}--v${version}--${randomUUID()}${storedExtension[type]}`;
    const target = this.publish(t.id, file, bytes);

    try {
      this.store.recordEffect(() => {
        if (replaces === undefined) {
          t.visuals = visual;
          this.store.save(t);
        }

        this.store.event(t, "agent.visual", {
          visual,
          title,
          file,
          mime_type: type,
          bytes: bytes.length,
        });
      });
    } catch (error) {
      rmSync(target, { force: true });
      throw error;
    }

    return visual;
  }

  /** Writes a new published file and returns its path. */
  private publish(taskId: string, file: string, bytes: Buffer) {
    const target = join(this.tasks.create(taskId, ...PUBLISHED), file);
    writeFileSync(target, bytes, { mode: 0o600, flag: "wx" });

    return target;
  }

  /**
   * Copies an image the worker viewed to `visuals/published`, so Chat can show
   * it as it was. The file must be in the task's workspace or attachments once
   * links resolve. A view never fails over its copy, so this returns nothing
   * and logs why when it can't make one.
   */
  keepViewed(
    t: Task,
    path: string,
    attachments: Attachments,
  ): ViewedImage | undefined {
    try {
      const source = realpathSync(path);

      const holds = (folder?: string) => {
        const root = folder && realPath(folder);

        return Boolean(root && within(root, source));
      };

      const attached = holds(attachments.folder(t.id));

      if (!attached && !holds(t.workspace)) {
        logEvent("info", "visuals.view_outside_task", { task_id: t.id });

        return undefined;
      }

      const bytes = readSource(source);
      const type = fileMime(bytes, source);

      if (!isViewedType(type)) {
        throw new ReportingInputError("The file isn't a whole image.");
      }

      const stored = basename(source);

      // A stored attachment's file name holds its message's id.
      const name =
        (attached &&
          attachments.list(t.id).find(({ file }) => file === stored)?.title) ||
        basename(path);

      const file = `${fileStem(name)}--${randomUUID()}${mimeExtension(type)}`;
      this.publish(t.id, file, bytes);

      return { name, file, mime_type: type, bytes: bytes.length };
    } catch (error) {
      logError("visuals.view_not_kept", error, { task_id: t.id });

      return undefined;
    }
  }

  /** A page of a published file and its path, by its file name. */
  async page(
    taskId: string,
    file: string,
    cursor?: string,
  ): Promise<VisualPage> {
    const event = this.store.visualEvent(taskId, file);

    const visual =
      event &&
      (eventPayload(event, "agent.visual") ??
        eventPayload(event, "tool.completed")?.viewed_image);

    if (!visual || !("file" in visual)) {
      throw new AttachmentError("This task has no visual with that file.");
    }

    const { mime_type, bytes } = visual;
    const image = isImageVisual(mime_type);

    const path = this.path(taskId, file);

    const page = await filePage(
      path,
      {
        binary: image,
        mime_type,
        valid: (content) =>
          content.length === bytes && validContent(content, mime_type, file),
      },
      cursor,
    );

    // The service wrote the file, so something else removed or changed it.
    if (page.state === "unavailable") {
      logEvent("warn", "visuals.unavailable", { task_id: taskId, file });
      throw new AttachmentError("The file is missing or changed.");
    }

    return { ...page, mime_type, path };
  }
}
