import { realpath } from "node:fs/promises";

import { AttachmentError } from "../../../shared/attachments/attachment-error.ts";
import { fileMime } from "../../../shared/attachments/file-type.ts";
import { eventPayload } from "../../../shared/events/payload.ts";
import type { Task } from "../../../shared/tasks/model.ts";
import type { Provider } from "../providers/types.ts";
import type { Store } from "../tasks/storage/store.ts";
import { within } from "../workspaces/workspace.ts";
import { filePage } from "./attachment-page.ts";

type Sources = { store: Store; providers: Map<string, Provider> };

/**
 * The image a task's tool generated, at the path its completed event
 * recorded. The file must resolve inside the folder where the task's provider
 * saves generated images, so the panel can't name any other file.
 */
export async function generatedImagePath(
  { store, providers }: Sources,
  task: Task,
  toolId: string,
) {
  const event = store.toolCompleted(task.id, toolId);
  const tool = event && eventPayload(event, "tool.completed");
  const recorded = tool?.generated_image && tool.input?.path;

  if (typeof recorded !== "string") {
    throw new AttachmentError("This task has no generated image with that ID.");
  }

  const folder = providers.get(task.provider)?.generatedImages?.(task);

  const [root, path] = await Promise.all([
    folder && realpath(folder).catch(() => undefined),
    realpath(recorded).catch(() => undefined),
  ]);

  // The row shows the recorded path.
  if (!path) throw new AttachmentError("The generated image is gone.");

  if (!root || !within(root, path)) {
    throw new AttachmentError(
      "The generated image is outside the worker's image folder.",
    );
  }

  return path;
}

/** A page of a task's generated PNG. */
export async function generatedImagePage(
  sources: Sources,
  task: Task,
  toolId: string,
  cursor?: string,
) {
  const path = await generatedImagePath(sources, task, toolId);

  const page = await filePage(
    path,
    {
      binary: true,
      mime_type: "image/png",
      valid: (content) => fileMime(content, path) === "image/png",
    },
    cursor,
  );

  if (page.state === "unavailable") {
    throw new AttachmentError("The generated image isn't a readable PNG.");
  }

  return page;
}
