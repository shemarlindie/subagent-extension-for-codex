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
 * One folder per task under a root, removed with its task. `name` labels the
 * root in logs.
 */
export class TaskFolders {
  private realRoot?: string;

  constructor(
    private root: string,
    private name: string,
  ) {}

  /**
   * The root's real path, since Claude Code matches folders as given. The
   * root itself must not be a link, so the sweep can't reach elsewhere.
   */
  base() {
    if (!this.realRoot) {
      mkdirSync(this.root, { recursive: true, mode: 0o700 });

      if (lstatSync(this.root).isSymbolicLink()) {
        throw new Error(`The ${this.name} folder ${this.root} is a link`);
      }

      this.realRoot = join(
        realpathSync(dirname(this.root)),
        basename(this.root),
      );
    }

    return this.realRoot;
  }

  /** The task's folder, by its real path. */
  folder(taskId: string) {
    return join(this.base(), taskId);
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
      logError(`${this.name}.remove_failed`, error, { task_id: taskId });

      return false;
    }
  }

  /**
   * Removes the empty folders in the task's `subfolder`, deepest first, then
   * the task folder if nothing else is in it. Files and links stay, with the
   * folders that hold them. It runs synchronously, so no turn can start
   * partway through.
   */
  prune(taskId: string, subfolder: string) {
    const folder = this.folder(taskId);
    if (!removeEmpty(join(folder, subfolder))) return;

    try {
      rmdirSync(folder);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "ENOTEMPTY" && code !== "ENOENT") throw error;
    }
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
        logEvent("info", `${this.name}.orphan_removed`, {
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
