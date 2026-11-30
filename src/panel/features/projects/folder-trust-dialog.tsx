import { Dialog } from "@base-ui/react/dialog";
import { useRef } from "react";

import type {
  FolderDecision,
  FolderTrust,
} from "../../../core/shared/projects/folder-trust.ts";
import { Button } from "../../shared/components/button/button.tsx";

interface FolderTrustDialogProps {
  repository: string;
  state?: FolderTrust;
  starting?: boolean;
  busy: boolean;
  error?: string;
  onChoose: (decision: FolderDecision) => void;
  onCancel: () => void;
  onRetry?: () => void;
  restoreFocus: () => HTMLElement | null;
}

export function FolderTrustDialog({
  repository,
  state,
  starting,
  busy,
  error,
  onChoose,
  onCancel,
  onRetry,
  restoreFocus,
}: FolderTrustDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);

  const labels = {
    trusted: starting ? "Trust folder and start" : "Trust folder",
    untrusted: starting ? "Keep untrusted and start" : "Mark untrusted",
  };

  function openChanged(open: boolean) {
    if (!open && !busy) onCancel();
  }

  return (
    <Dialog.Root open disablePointerDismissal onOpenChange={openChanged}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dialog-overlay folder-trust-overlay" />
        <Dialog.Popup
          id="folder-trust-dialog"
          className="dialog"
          initialFocus={cancel}
          finalFocus={restoreFocus}
        >
          <Dialog.Title>
            {starting ? "Trust this folder in Codex?" : "Codex folder trust"}
          </Dialog.Title>
          <code className="managed-project-path">{repository}</code>
          {state && (!starting || error) && (
            <p>
              Current trust: {state.effective ?? "undecided"}
              {state.source && state.source !== repository && (
                <>
                  {" "}
                  (inherited from <code>{state.source}</code>)
                </>
              )}
            </p>
          )}
          <Dialog.Description>
            Trusted folder settings can run code automatically. Your choice also
            applies to other Codex sessions that use this Codex home.
          </Dialog.Description>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {!state && !error && <p role="status">Reading folder trust…</p>}
          <div className="folder-trust-actions">
            {state &&
              (["trusted", "untrusted"] as const).map((choice) => (
                <Button
                  key={choice}
                  variant={choice === "trusted" ? "primary" : "default"}
                  disabled={busy}
                  onClick={() =>
                    onChoose({
                      repository: state.repository,
                      version: state.version,
                      choice,
                    })
                  }
                >
                  {labels[choice]}
                </Button>
              ))}
            {!state && error && (
              <Button disabled={busy} onClick={onRetry}>
                Retry
              </Button>
            )}
            <Button ref={cancel} disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
