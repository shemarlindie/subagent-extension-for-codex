import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  expiringSignIn,
  hiddenUntilKey,
  HIDE_MS,
  signInWarning,
} from "../../../../../panel/features/providers/sign-in-expiry.ts";
import type { Worker } from "../../../../../panel/features/providers/types.ts";
import { IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Notice } from "../../ui/notice.tsx";
import { view } from "../../ui/view.ts";

/** Says when a worker's sign-in ends, until the user hides it for a day. */
function SignInNotice({ worker }: { worker: Worker }) {
  const { storage, host, state } = view();
  const signIn = expiringSignIn(worker);
  const key = hiddenUntilKey(worker.provider);
  if (!signIn || Date.now() < Number(storage.getItem(key))) return null;

  return (
    <Notice
      tone="warning"
      message={`${signInWarning(signIn, state.host)} ${signIn.command} in a terminal to sign in again.`}
    >
      <IconAction
        icon="close"
        iconSize={9}
        id={`sign-in-dismiss-${worker.provider}`}
        label="Dismiss"
        onPress={() => {
          storage.setItem(key, String(Date.now() + HIDE_MS));
          host.redraw();
        }}
      />
    </Notice>
  );
}

/** Which workers can't start tasks, and which sign-ins end soon. */
export function WorkerNotices() {
  const { workers } = view().state;

  return (
    <Box flexDirection="column">
      {workers.map(({ provider, readiness }) =>
        readiness?.ready === false ? (
          <Notice
            tone="error"
            heading={`${providerName(provider, workers)} can't start tasks`}
            message={readiness.message}
          />
        ) : null,
      )}
      {workers.map((worker) => (
        <SignInNotice worker={worker} />
      ))}
    </Box>
  );
}
