import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { Button } from "../button/button.tsx";
import { Presence } from "../motion/presence.tsx";
import { Notice } from "../notice/notice.tsx";

/**
 * A failed action's reason, kept until dismissed. The shell shows it, or the
 * open dialog does, since a modal hides and blocks the shell.
 */
export function ActionFailureBanner() {
  const controller = useController();
  const actionFailure = useSnapshot((state) => state.actionFailure);

  return (
    <Presence show={Boolean(actionFailure)}>
      {actionFailure && (
        <Notice
          tone="error"
          className="context-error"
          message={<span role="alert">{actionFailure}</span>}
          inlineAction={
            <Button
              variant="text"
              aria-label="Dismiss action failure"
              onClick={controller.dismissActionFailure}
            >
              Dismiss
            </Button>
          }
        />
      )}
    </Presence>
  );
}
