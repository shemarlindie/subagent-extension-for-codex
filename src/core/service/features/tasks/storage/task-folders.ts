import {
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmdirSync,
} from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { logError, logEvent } from "../../../platform/logging/logger.ts";

/** Generated task IDs, the only folder names the sweep removes. */
export const TASK_FOLDER =
  /^task_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Each task's data folder, `<data>/tasks/<task id>`, which holds the files the
 * service keeps for the task, such as attachments and visuals. Features name
 * their own subfolders and create them here. The task's folder goes when the
 * task is deleted, and archive cleanup removes its empty folders.
 */
export class TaskFolders {
  private realRoot?: string;

  constructor(private root: string) {}

  /**
   * The root's real path, since Claude Code matches folders as given. The
   * root itself must not be a link, so the sweep can't reach elsewhere.
   */
  base() {
    if (!this.realRoot) {
      mkdirSync(this.root, { recursive: true, mode: 0o700 });

      if (lstatSync(this.root).isSymbolicLink()) {
        throw new Error(`The task data folder ${this.root} is a link`);
      }

      this.realRoot = join(
        realpathSync(dirname(this.root)),
        basename(this.root),
      );
    }

    return this.realRoot;
  }

  /** The task's folder, or a subfolder of it, by its real path. */
  folder(taskId: string, ...subfolders: string[]) {
    return join(this.base(), taskId, ...subfolders);
  }

  /**
   * Creates the task's folder or a subfolder of it, private to the user,
   * and returns its path.
   */
  create(taskId: string, ...subfolders: string[]) {
    const folder = this.folder(taskId, ...subfolders);
    mkdirSync(folder, { recursive: true, mode: 0o700 });

    return folder;
  }

  /**
   * Removes the task's folder and returns whether it succeeded. A failure is
   * logged, and the startup sweep removes the folder once its task is gone.
   */
  async discard(taskId: string) {
    try {
      await rm(this.folder(taskId), { recursive: true, force: true });

      return true;
    } catch (error) {
      logError("task_data.remove_failed", error, { task_id: taskId });

      return false;
    }
  }

  /**
   * Removes the task's empty folders, deepest first, and the task folder
   * itself once nothing is left. Files and links stay, with the folders that
   * hold them. It runs synchronously, so a writer that creates a folder and
   * its first file in one synchronous step never loses the folder.
   */
  prune(taskId: string) {
    removeEmpty(this.folder(taskId));
  }

  /**
   * Removes task folders whose task is gone, left by a crash or a failed
   * removal. Leaves anything else in the root alone.
   */
  async sweep(taskExists: (id: string) => boolean) {
    const entries = await readdir(this.base(), { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory() || !TASK_FOLDER.test(entry.name)) continue;
      if (taskExists(entry.name)) continue;

      if (await this.discard(entry.name)) {
        logEvent("info", "task_data.orphan_removed", {
          task_id: entry.name,
        });
      }
    }
  }
}

/**
 * Removes `folder` and the folders below it that hold no files, and returns
 * whether `folder` is gone.
 */
function removeEmpty(folder: string): boolean {
  let entries;

  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }

  let empty = true;

  for (const entry of entries) {
    // Each empty subfolder goes even when a sibling keeps this one.
    if (!entry.isDirectory() || !removeEmpty(join(folder, entry.name))) {
      empty = false;
    }
  }

  if (empty) rmdirSync(folder);

  return empty;
}
