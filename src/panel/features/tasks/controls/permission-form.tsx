import { Dialog } from "@base-ui/react/dialog";

import { inputPresentation } from "../../../../core/shared/providers/input-presentation.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { dialogStale } from "../../../app/state/scope-reconciliation.ts";
import type { Task } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import {
  defineDialog,
  firstTextField,
} from "../../../shared/dialogs/dialog-definition.ts";
import { Field } from "../../../shared/forms/fields.tsx";
import { usePersistedDialogForm } from "../../../shared/forms/use-persisted-dialog-form.ts";
import { permissionInputDetails } from "./permission-input-details.tsx";

type PermissionFormProps = {
  task: Task;
  request: NonNullable<Task["pending_input"]>;
};

function PermissionForm({ task, request }: PermissionFormProps) {
  const controller = useController();

  const { busy, formError, stale } = useSnapshot(
    ["busy", "formError"],
    (state) => ({
      stale: dialogStale(state),
    }),
  );

  const presentation = inputPresentation(request);
  const { description, details } = permissionInputDetails(request);

  const { register, handleSubmit } = usePersistedDialogForm("respond", {
    response: "",
  });

  const disabled = busy || stale;

  const decide = (approved: boolean) =>
    controller.handle(
      handleSubmit((values) =>
        controller.submit(async () => {
          await controller.tool("submit_input", {
            task_id: task.id,
            request_id: request.id,
            approved,
            message: values.response,
          });
        }),
      ),
    );

  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <p className="form-note">{presentation.description}</p>
      <p className="form-note">
        Tool: <code>{request.tool}</code>
      </p>
      {presentation.formMessage && (
        <p className="form-note">{presentation.formMessage}</p>
      )}
      {description && <p>{description}</p>}
      {details}
      <Field id="response" label="Message (optional)">
        <textarea id="response" maxLength={20000} {...register("response")} />
      </Field>
      <div id="form-error" className="form-error error" role="alert">
        {formError}
      </div>
      <footer>
        <Dialog.Close
          type="button"
          disabled={busy}
          onClick={() => controller.dismiss()}
        >
          Close
        </Dialog.Close>
        <Button disabled={disabled} onClick={decide(false)}>
          Deny
        </Button>
        <Button variant="primary" disabled={disabled} onClick={decide(true)}>
          {presentation.approveLabel}
        </Button>
      </footer>
    </form>
  );
}

export const permissionDialog = defineDialog<"respond">({
  title: () => "Review permission request",
  // Worker questions answer inline in Chat instead.
  render: ({ task }) =>
    task.pending_input && (
      <PermissionForm task={task} request={task.pending_input} />
    ),
  initialFocus: firstTextField,
});
