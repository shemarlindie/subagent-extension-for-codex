import { Choice } from "../../ui/choice.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Toggle } from "../../ui/toggle.tsx";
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
    <Box flexDirection="column">
      {options && (
        <Choice
          id="delegate-permission"
          label="Permission mode"
          value={permission.value}
          disabled={disabled || Boolean(requiredLabel)}
          options={options}
          onSelect={(permission_mode) => update({ permission_mode })}
        />
      )}
      <Help>{help}</Help>
      {blocked && <Text color="warning">{blocked}</Text>}
      {permissions?.sandbox && (
        <Toggle
          id="delegate-sandbox"
          label="Bash sandbox"
          help={permissions.sandbox.help}
          checked={values.sandbox === "on"}
          disabled={disabled}
          onChange={(on) => update({ sandbox: on ? "on" : "off" })}
        />
      )}
      {permissions?.approvalDecider && (
        <Box flexDirection="column">
          <Choice
            id="delegate-decider"
            label="Approval decision maker"
            value={values.approval_decider}
            disabled={disabled}
            options={[
              { value: "user", label: "User" },
              { value: "parent_agent", label: "Parent agent" },
            ]}
            onSelect={(approval_decider) => update({ approval_decider })}
          />
          {permissions.approvalDeciderHelp && (
            <Help>{permissions.approvalDeciderHelp}</Help>
          )}
        </Box>
      )}
    </Box>
  );
}
