import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Help, Warning } from "../../ui/feedback.tsx";
import { Switch } from "../../ui/switch.tsx";
import type { DelegateFieldProps } from "./delegate-form.tsx";

/** What the worker may do without asking, and who answers when it asks. */
export function PermissionFields({ dialog, draft }: DelegateFieldProps) {
  const { values, worker, project, permission, update } = draft;
  const { permissions, options, requiredLabel, help, blocked } = permission;
  const { statuses } = dialog;

  const disabled =
    statuses.workers !== "ready" || statuses.settings !== "ready";

  if (!worker.info) {
    return disabled || project.pending ? (
      <Help>Loading permission options.</Help>
    ) : null;
  }

  return (
    <Box flexDirection="column" gap="xs">
      {options ? (
        <Choice
          id="delegate-permission"
          label="Permission mode"
          help={help}
          value={permission.value}
          disabled={disabled || Boolean(requiredLabel)}
          options={options}
          onSelect={(permission_mode) => update({ permission_mode })}
        />
      ) : (
        <Help>{help}</Help>
      )}
      {blocked && <Warning>{blocked}</Warning>}
      {permissions?.sandbox && (
        <Switch
          id="delegate-sandbox"
          label="Bash sandbox"
          help={permissions.sandbox.help}
          checked={values.sandbox === "on"}
          disabled={disabled}
          onChange={(on) => update({ sandbox: on ? "on" : "off" })}
        />
      )}
      {permissions?.approvalDecider && (
        <Choice
          id="delegate-decider"
          label="Approval decision maker"
          help={permissions.approvalDeciderHelp}
          value={values.approval_decider}
          disabled={disabled}
          options={[
            { value: "user", label: "User" },
            { value: "parent_agent", label: "Parent agent" },
          ]}
          onSelect={(approval_decider) => update({ approval_decider })}
        />
      )}
    </Box>
  );
}
