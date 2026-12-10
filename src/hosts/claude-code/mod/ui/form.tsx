import type { RenderChildren } from "claude-code";

import { dialogStale } from "../../../../panel/app/state/scope-reconciliation.ts";
import { Action } from "./action.tsx";
import { Box, Text } from "./elements.ts";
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
    <Box flexDirection="column">
      {state.formError && <Text color="error">{state.formError}</Text>}
      <Box columnGap={1} flexWrap="wrap">
        <Action
          id="form-dismiss"
          label={dismissLabel}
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
      </Box>
    </Box>
  );
}
