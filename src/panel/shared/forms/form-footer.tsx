import { Dialog } from "@base-ui/react/dialog";
import { memo, type ReactNode } from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { dialogStale } from "../../app/state/scope-reconciliation.ts";
import { Button } from "../components/button/button.tsx";
import { Presence } from "../components/motion/presence.tsx";

interface FormFooterProps {
  label: string;
  variant?: "primary" | "danger";
  disabled?: boolean;
  dismissLabel?: string;
  /** Other actions, placed before the submit button. */
  children?: ReactNode;
}

export const FormFooter = memo(function FormFooter({
  label,
  variant = "primary",
  disabled = false,
  dismissLabel = "Cancel",
  children,
}: FormFooterProps) {
  const controller = useController();

  const { formError, busy, stale } = useSnapshot(
    ["formError", "busy"],
    (state) => ({ stale: dialogStale(state) }),
  );

  return (
    <>
      <Presence show={Boolean(formError)}>
        <div id="form-error" className="form-error error" role="alert">
          {formError}
        </div>
      </Presence>
      <footer>
        <Dialog.Close
          type="button"
          id="dismiss"
          disabled={busy}
          onClick={() => controller.dismiss()}
        >
          {dismissLabel}
        </Dialog.Close>
        {children}
        <Button
          id="submit"
          type="submit"
          variant={variant}
          disabled={busy || stale || disabled}
        >
          {busy ? "Working…" : label}
        </Button>
      </footer>
    </>
  );
});
