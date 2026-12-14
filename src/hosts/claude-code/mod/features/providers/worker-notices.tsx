import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  expiringSignIn,
  hiddenUntilKey,
  HIDE_MS,
  SIGN_IN_WARNING_MS,
  signInWarning,
} from "../../../../../panel/features/providers/sign-in-expiry.ts";
import type { Worker } from "../../../../../panel/features/providers/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box } from "../../ui/elements.ts";
import { Notice } from "../../ui/notice.tsx";
import { redrawAt, view } from "../../ui/view.ts";
import { openSettingsPage } from "../settings/settings-page.tsx";

/** Says when a worker's sign-in ends, until the user hides it for a day. */
function SignInNotice({ worker }: { worker: Worker }) {
  const { storage, host, state } = view();
  const { readiness } = worker;
  if (!readiness?.ready || !readiness.credential_expires_at) return null;
  const key = hiddenUntilKey(worker.provider);
  const expires = Date.parse(readiness.credential_expires_at);

  const show = Math.max(
    expires - SIGN_IN_WARNING_MS,
    Number(storage.getItem(key)) || 0,
  );

  if (Date.now() < show) {
    redrawAt(show);

    return null;
  }

  const signIn = expiringSignIn(worker);
  if (!signIn) return null;
  if (!signIn.expiry.ended) redrawAt(expires);

  return (
    <Notice
      tone="warning"
      message={`${signInWarning(signIn, state.host)} ${signIn.command} in a terminal to sign in again.`}
    >
      <IconAction
        icon="close"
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

/** A worker that can't start tasks, with how to look into it and check again. */
function Unready({ worker }: { worker: Worker }) {
  const { controller, state } = view();
  const { provider, readiness } = worker;
  if (readiness?.ready !== false) return null;

  return (
    <Notice
      tone="error"
      heading={`${providerName(provider, state.workers)} can't start tasks`}
      message={readiness.message}
    >
      <Actions>
        <Action
          id={`worker-diagnostics-${provider}`}
          label="Diagnostics"
          quiet
          disabled={state.busy || Boolean(state.dialog)}
          onPress={() => openSettingsPage("about")}
        />
        {/* Each refresh reads unready workers again. */}
        <Action
          id={`worker-check-${provider}`}
          label="Check again"
          disabled={!state.connected}
          onPress={() => controller.refresh()}
        />
      </Actions>
    </Notice>
  );
}

/** Which workers can't start tasks, and which sign-ins end soon. */
export function WorkerNotices() {
  const { workers } = view().state;

  return (
    <Box flexDirection="column">
      {workers.map((worker) => (
        <Unready worker={worker} />
      ))}
      {workers.map((worker) => (
        <SignInNotice worker={worker} />
      ))}
    </Box>
  );
}
