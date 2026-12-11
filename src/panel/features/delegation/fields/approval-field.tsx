import { memo } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import { Presence } from "../../../shared/components/motion/presence.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import type { DelegateValues } from "../delegate-values.ts";
import type { TaskWorker } from "../delegation.ts";
import { useTaskPermission } from "../use-task-permission.ts";
import { SandboxField } from "./sandbox-field.tsx";

interface ApprovalFieldProps {
  form: UseFormReturn<DelegateValues>;
  worker: TaskWorker;
  /** Saved settings, which name the mode "Use extension setting" runs. */
  defaults?: unknown;
  disabled?: boolean;
  loading?: boolean;
}

/** The worker's modes, or a stand-in once it's known to have none. */
const fallbackPermissions = (
  options: { value: string; label: string }[] | undefined,
  unresolved: boolean,
) => options ?? (unresolved ? [] : [{ value: "inherit", label: "Inherit" }]);

export const ApprovalField = memo(function ApprovalField({
  form: { control, setValue },
  worker,
  defaults,
  disabled = false,
  loading = false,
}: ApprovalFieldProps) {
  const mode = useWatch({ control, name: "permission_mode" });
  const unresolved = loading && !worker.info;

  const { permissions, options, requiredLabel, help, blocked } =
    useTaskPermission(worker, mode, setValue, defaults);

  return (
    <>
      <div className="permission-row">
        <Field id="permission-mode" label="Permission mode">
          <FormSelect
            control={control}
            name="permission_mode"
            id="permission-mode"
            label="Permission mode"
            describedBy="permission-mode-help"
            disabled={disabled || !permissions || Boolean(requiredLabel)}
            loading={loading}
            loadingLabel="Loading permission options"
            placeholder={unresolved ? "Loading…" : undefined}
            options={fallbackPermissions(options, unresolved)}
          />
          <p id="permission-mode-help" className="help">
            {unresolved ? "Loading permission options." : help}
            {blocked && <span className="help warn"> {blocked}</span>}
          </p>
        </Field>
        <SandboxField
          control={control}
          permissions={permissions}
          unresolved={unresolved}
          disabled={disabled}
          loading={loading}
        />
      </div>
      <Presence show={Boolean(permissions?.approvalDecider) || unresolved}>
        <Field id="approval-decider" label="Approval decision maker">
          <FormSelect
            control={control}
            name="approval_decider"
            id="approval-decider"
            label="Approval decision maker"
            disabled={disabled}
            loading={loading}
            loadingLabel="Loading approval options"
            placeholder={unresolved ? "Loading…" : undefined}
            options={
              unresolved
                ? []
                : [
                    { value: "user", label: "User" },
                    { value: "parent_agent", label: "Parent agent" },
                  ]
            }
          />
          <p className="help">
            {unresolved
              ? "Loading approval options."
              : permissions?.approvalDeciderHelp}
          </p>
        </Field>
      </Presence>
    </>
  );
});
