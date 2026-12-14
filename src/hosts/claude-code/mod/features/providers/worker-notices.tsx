import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  expiringSignIn,
  hiddenUntilKey,
  HIDE_MS,
  signInWarning,
} from "../../../../../panel/features/providers/sign-in-expiry.ts";
import type { Worker } from "../../../../../panel/features/providers/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box } from "../../ui/elements.ts";
import { Notice } from "../../ui/notice.tsx";
import { view } from "../../ui/view.ts";
import { openSettingsPage } from "../settings/settings-page.tsx";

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
