import type { Delivery } from "../../../../../core/shared/tasks/model.ts";
import type { Controller } from "../../../../app/state/controller.ts";
import type { Task } from "../../../../app/state/types.ts";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { draftFileIds } from "../../../attachments/draft-file.ts";
import { loadedFiles } from "../../../attachments/loaded-files.ts";

/**
 * Sends the task's composer draft and files, once the files load, and records
 * progress and any failure in the task's session. It does nothing without a
 * message or while another action runs. `onStart` runs once a send begins.
 */
export async function sendDraft(
  controller: Controller,
  task: Task,
  delivery: Delivery,
  onStart?: () => void,
) {
  const { session } = controller;

  const {
    composerDraft: text,
    composerSending,
    files,
  } = session.get("task", task.id);

  const message = text.trim();

  if (!message || composerSending || controller.getSnapshot().busy) return;

  onStart?.();

  session.update("task", task.id, {
    composerSending: true,
    composerStopping: delivery === "interrupt",
    composerError: undefined,
  });

  let failure: string | undefined;

  // The composer stays editable while sending. Only clear the draft that
  // was acknowledged, including when the composer has since closed or the
  // acknowledgement arrives after the send timed out.
  const delivered = () => {
    const now = session.get("task", task.id);

    session.update("task", task.id, {
      ...(now.composerDraft === text &&
      draftFileIds(now.files) === draftFileIds(files)
        ? { composerDraft: "", files: undefined, fileErrors: undefined }
        : {}),
      ...(now.composerError === failure ? { composerError: undefined } : {}),
    });
  };

  try {
    failure = await controller.taskActions.sendMessage(
      task,
      message,
      delivery,
      delivered,
      await loadedFiles(session, "task", task.id),
    );
  } catch (error) {
    failure = errorMessage(error);
  }

  session.update("task", task.id, {
    composerError: failure,
    composerSending: undefined,
    composerStopping: undefined,
  });
}

/** Stops the task's turn. Pending steers then go out at once as the next turn. */
export async function stopTurn(controller: Controller, task: Task) {
  const { session } = controller;

  session.update("task", task.id, {
    composerStopping: true,
    composerError: undefined,
  });

  try {
    session.update("task", task.id, {
      composerError: await controller.taskActions.interruptTask(
        task,
        task.pending_steers.length > 0,
      ),
    });
  } finally {
    session.update("task", task.id, { composerStopping: undefined });
  }
}
