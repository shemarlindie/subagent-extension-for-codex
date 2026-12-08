import { mkdir, readdir, rename, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { logEvent } from "../../platform/logging/logger.ts";
import {
  TASK_FOLDER,
  type TaskFolders,
} from "../tasks/storage/task-folders.ts";

/**
 * Moves `<data>/attachments`, where earlier versions kept attachments, into
 * each task's folder, and its staged copies to `stagedRoot`. Removes the old
 * folder once it's empty, so later starts find nothing to move.
 */
export async function moveLegacyAttachments(
  data: string,
  tasks: TaskFolders,
  stagedRoot: string,
) {
  const legacy = join(data, "attachments");

  const entries = await readdir(legacy, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    },
  );

  if (!entries) return;
  let moved = 0;

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let target: string;

    if (entry.name === "staged") {
      target = stagedRoot;
    } else if (TASK_FOLDER.test(entry.name)) {
      target = join(tasks.folder(entry.name), "attachments");
    } else {
      continue;
    }

    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await rename(join(legacy, entry.name), target);
    moved++;
  }

  // Anything left over stays, and the next start tries again.
  await rmdir(legacy);
  logEvent("info", "attachments.moved", { folders: moved });
}
