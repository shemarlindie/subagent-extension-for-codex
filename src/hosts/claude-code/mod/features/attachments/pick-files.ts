import { ATTACHMENT_LIMITS } from "../../../../../core/shared/attachments/model.ts";
import {
  draftUpload,
  fileLimit,
  type DraftFile,
} from "../../../../../panel/features/attachments/draft-file.ts";
import { base64Bytes } from "../../../../../panel/features/file-preview/file-format.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import type { LocalState } from "../../runtime/local-state.ts";
import { view } from "../../ui/view.ts";

export type DraftTarget = { scope: "task" | "newTask"; id: string };

let nextId = 0;
export const paths = new WeakMap<DraftFile, string>();

// Leaving the draft clears the picker along with its preview.
const PICKER = "preview:draft-picker";
export const pickingFiles = (local: LocalState) => Boolean(local.get(PICKER));

/** Keep a selection together so a send cannot pick up a partial batch. */
export async function browse(draft: DraftTarget, onClose: () => void) {
  const { local, controller, host } = view();
  if (pickingFiles(local)) return;
  const { scope, id } = draft;
  const current = () => local.get(PICKER) === draft;
  local.set(PICKER, draft);

  try {
    const chosen = await controller.tool<string[]>("browse_files");
    if (!chosen.length || !current()) return;
    const files = [...(controller.session.get(scope, id).files ?? [])];
    const fileErrors: string[] = [];

    for (const path of chosen) {
      if (files.length >= ATTACHMENT_LIMITS.count) {
        fileErrors.push(`Choose up to ${ATTACHMENT_LIMITS.count} files.`);
        break;
      }

      // The picker returns literal paths. Upload names cannot contain separators.
      const name = path.slice(path.lastIndexOf("/") + 1).replaceAll("\\", "_");
      const data = await host.readFile(path).catch(() => undefined);
      if (!current()) return;

      if (data === undefined) {
        fileErrors.push(
          `Could not read ${name}. Check file access and the 4 MiB limit.`,
        );

        continue;
      }

      const size = base64Bytes(data);
      const problem = fileLimit({ size }, files);

      if (problem) {
        fileErrors.push(`${name}: ${problem}`);
        continue;
      }

      const file = {
        id: ++nextId,
        name,
        size,
        upload: draftUpload(name, data),
      };

      paths.set(file, path);
      files.push(file);
    }

    controller.session.update(scope, id, { files, fileErrors });
  } catch (error) {
    if (current()) {
      controller.session.update(scope, id, {
        fileErrors: [errorMessage(error)],
      });
    }
  } finally {
    if (current()) {
      local.clear(PICKER);
      onClose();
    }
  }
}
