import type {
  ArchiveDialog,
  DeleteDialog,
  HandoffDialog,
} from "../../../../../panel/app/state/types.ts";
import { archiveReview } from "../../../../../panel/features/tasks/archive/archive-review.ts";
import { handoffMessage } from "../../../../../panel/features/tasks/controls/handoff-message.ts";
import { deleteTasks } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { view } from "../../ui/view.ts";
import { DeletionDetails, deletionReview } from "./deletion-details.tsx";
import { dialogField } from "./dialog-field.ts";
import { ParentMessage } from "./parent-message.tsx";
import { PendingWork } from "./pending-work.tsx";

/** Sends this session a message about a task, a reply or a file. */
export function HandoffForm({ dialog }: { dialog: HandoffDialog }) {
  const message = dialogField(
    "handoff",
    "message",
    handoffMessage(dialog.task, dialog.target),
  );

  return <ParentMessage message={message} />;
}

/** Confirms deleting a task, with a choice to delete the provider's session too. */
export function DeleteForm({ dialog }: { dialog: DeleteDialog }) {
  const { controller, host } = view();
  const ids = [dialog.task.id];

  const includeSession = dialogField("delete", "deleteAgentTask", false);

  const review = deletionReview(ids, includeSession.value);

  const remove = () =>
    controller.submit(
      () => deleteTasks(controller, ids, review),
      false,
      () => controller.selection.back(),
    );

  return (
    <Box flexDirection="column" gap="md">
      <Text>
        Delete this task and the resources listed below? This can't be undone.
      </Text>
      <DeletionDetails
        single
        review={review}
        onIncludeSession={(value) => {
          includeSession.save(value);
          host.redraw();
        }}
      />
      <FormFooter
        label="Delete task"
        disabled={!review.confirmation}
        onSubmit={remove}
      />
    </Box>
  );
}

/** Lists the pending work that stops before the tasks are archived. */
export function ArchiveForm({ dialog }: { dialog: ArchiveDialog }) {
  const { controller, state } = view();

  const { label, empty, pending, submit } = archiveReview(
    controller,
    dialog,
    state.tasks,
  );

  return (
    <Box flexDirection="column" gap="md">
      {!pending ? (
        <Text>{empty}</Text>
      ) : (
        <Box flexDirection="column" gap="xs">
          <PendingWork lead={pending.lead} work={pending.work} />
          <Help>{pending.help}</Help>
        </Box>
      )}
      <FormFooter label={label} onSubmit={submit} />
    </Box>
  );
}
