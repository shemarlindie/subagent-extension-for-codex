import { useSnapshot } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { expiringSignIn, signInWarning } from "./sign-in-expiry.ts";
import type { Worker } from "./types.ts";
import { useSignInExpiryDismissal } from "./use-sign-in-expiry-dismissal.ts";

/**
 * Says when a ready worker's stored sign-in ends and how to sign in again,
 * from 10 days before. Dismissing hides it for a day.
 */
export function SignInExpiryNotice({ worker }: { worker: Worker }) {
  const host = useSnapshot((state) => state.host);
  const { hidden, dismiss } = useSignInExpiryDismissal(worker.provider);
  const signIn = expiringSignIn(worker);

  return (
    <Presence show={Boolean(signIn) && !hidden}>
      {signIn && (
        <div className="worker-readiness" role="status">
          <Notice
            tone="warning"
            icon="clock"
            message={
              <>
                {signInWarning(signIn, host)} <code>{signIn.command}</code> in a
                terminal to sign in again.
              </>
            }
            inlineAction={
              <Button variant="text" onClick={dismiss}>
                Dismiss
              </Button>
            }
          />
        </div>
      )}
    </Presence>
  );
}
