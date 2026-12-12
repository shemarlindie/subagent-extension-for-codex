import { Collapsible } from "@base-ui/react/collapsible";
import { useEffect, useRef, useState } from "react";

import { inputPresentation } from "../../../../core/shared/providers/input-presentation.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import type { Task } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { Notice } from "../../../shared/components/notice/notice.tsx";
import { permissionInputDetails } from "./permission-input-details.tsx";

type InlinePermissionRequestProps = {
  task: Task;
  request: NonNullable<Task["pending_input"]>;
};

export function InlinePermissionRequest({
  task,
  request,
}: InlinePermissionRequestProps) {
  const controller = useController();
  const busy = useSnapshot((state) => state.busy);
  const presentation = inputPresentation(request);
  const { description, details } = permissionInputDetails(request);
  const heading = "Permission request";
  const [message, setMessage] = useState("");
  const [messageOpen, setMessageOpen] = useState(false);
  const messageInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!messageOpen) return;

    // Wait until Base UI has expanded the panel before moving focus into it.
    const frame = requestAnimationFrame(() => messageInput.current?.focus());

    return () => cancelAnimationFrame(frame);
  }, [messageOpen]);

  const decide = (approved: boolean) => () =>
    void (async () => {
      setError(undefined);

      const failure = await controller.taskActions.decidePermission(
        task,
        approved,
        message,
      );

      if (failure) setError(failure);
    })();

  return (
    <form
      className="permission-request"
      aria-label={`${heading}: ${request.tool}`}
      onSubmit={(event) => event.preventDefault()}
    >
      <Notice
        tone="plain"
        icon="shield-check"
        heading={heading}
        metadata={request.tool}
        message={
          <>
            {request.presentation?.description &&
              presentation.description !== description && (
                <div>{presentation.description}</div>
              )}
            {presentation.formMessage && <div>{presentation.formMessage}</div>}
            {description}
          </>
        }
        actions={
          <>
            <Button disabled={busy} onClick={decide(false)}>
              Deny
            </Button>
            <Button variant="primary" disabled={busy} onClick={decide(true)}>
              {presentation.approveLabel}
            </Button>
          </>
        }
      >
        {details}
        <Collapsible.Root
          className="permission-message"
          open={messageOpen}
          onOpenChange={setMessageOpen}
        >
          <Collapsible.Trigger className="permission-message-trigger">
            <span>Add a message</span>
            <Icon
              name="chevron-down"
              size={10}
              className="permission-message-chevron"
            />
          </Collapsible.Trigger>
          <Collapsible.Panel className="collapse-panel" keepMounted>
            <div className="permission-message-content">
              <input
                ref={messageInput}
                type="text"
                className="permission-message-input"
                aria-label="Optional message to worker"
                placeholder="Message to worker"
                maxLength={20000}
                value={message}
                onChange={(event) => setMessage(event.currentTarget.value)}
              />
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
        {error && (
          <div className="form-error error" role="alert">
            {error}
          </div>
        )}
      </Notice>
    </form>
  );
}
