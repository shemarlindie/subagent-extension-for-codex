import { memo } from "react";

import { scalarText } from "../../../../../core/shared/text.ts";
import {
  useController,
  useSnapshot,
} from "../../../../app/state/controller-context.tsx";
import { pendingQuestions } from "../../../../app/state/selectors.ts";
import type { Task } from "../../../../app/state/types.ts";
import { Button } from "../../../../shared/components/button/button.tsx";
import { Presence } from "../../../../shared/components/motion/presence.tsx";
import {
  Notice,
  NoticeText,
} from "../../../../shared/components/notice/notice.tsx";
import { InlinePermissionRequest } from "../../controls/inline-permission-request.tsx";
import { QuestionForm } from "../../controls/question-form.tsx";

type PendingInputProps = { task: Task };

/**
 * The worker's question or permission request at the end of Chat. Questions
 * render as cards and permissions include their review details and actions.
 */
export const PendingInput = memo(function PendingInput({
  task,
}: PendingInputProps) {
  const controller = useController();
  const busy = useSnapshot((state) => state.busy);
  const pending = task.pending_input;

  const isQuestion = pending?.kind === "question";
  const isPermission = pending?.kind === "permission";
  const hasQuestions = isQuestion && pendingQuestions(task).length > 0;

  // Pending requests fold in and out so the messages above don't jump.
  return (
    <>
      <Presence show={hasQuestions}>
        {/* Keyed so a new request starts with fresh answers. */}
        {pending && (
          <QuestionForm key={pending.id} task={task} request={pending} />
        )}
      </Presence>
      <Presence show={isPermission}>
        {pending && (
          <InlinePermissionRequest
            key={pending.id}
            task={task}
            request={pending}
          />
        )}
      </Presence>
      <Presence show={isQuestion && !hasQuestions}>
        {/* A question without a questions list falls back to the generic review. */}
        <Notice
          tone="info"
          icon="help"
          heading="Input needed"
          message={
            <NoticeText>
              {scalarText(pending?.input.description, pending?.tool)}
            </NoticeText>
          }
          actions={
            <Button
              id="respond"
              variant="primary"
              disabled={busy}
              onClick={() => controller.open({ kind: "respond", task })}
            >
              Review request
            </Button>
          }
        />
      </Presence>
    </>
  );
});
