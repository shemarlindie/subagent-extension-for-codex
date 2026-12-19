import type { RenderChildren } from "claude-code";

import { dialogStale } from "../../../../panel/app/state/scope-reconciliation.ts";
import { Action } from "./action.tsx";
import { Actions } from "./actions.tsx";
import { Box } from "./elements.ts";
import { Failure } from "./feedback.tsx";
import { view } from "./view.ts";

type FormFooterProps = {
  label: string;
  disabled?: boolean;
  dismissLabel?: string;
  onSubmit: () => unknown;
  /** Other actions, before the submit button. */
  children?: RenderChildren;
};

/** The open form's error, then its Cancel and submit buttons. */
export function FormFooter({
  label,
  disabled = false,
  dismissLabel = "Cancel",
  onSubmit,
  children,
}: FormFooterProps) {
  const { controller, state } = view();

  return (
    <Box flexDirection="column" gap="xs">
      {state.formError && <Failure>{state.formError}</Failure>}
      <Actions>
        <Action
          id="form-dismiss"
          label={dismissLabel}
          quiet
          disabled={state.busy}
          onPress={() => controller.dismiss()}
        />
        {children}
        <Action
          id="form-submit"
          label={state.busy ? "Working…" : label}
          primary
          disabled={state.busy || dialogStale(state) || disabled}
          onPress={onSubmit}
        />
      </Actions>
    </Box>
  );
}
