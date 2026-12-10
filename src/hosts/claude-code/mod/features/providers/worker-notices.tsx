import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  expiringSignIn,
  hiddenUntilKey,
  HIDE_MS,
} from "../../../../../panel/features/providers/sign-in-expiry.ts";
import type { Worker } from "../../../../../panel/features/providers/types.ts";
import { formatUserDateTime } from "../../../../../panel/shared/utils/user-date-time.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Notice } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";

const DATE_ONLY = {
  hour: undefined,
  minute: undefined,
  second: undefined,
  timeZoneName: undefined,
} satisfies Intl.DateTimeFormatOptions;

/** Says when a worker's sign-in ends, until the user hides it for a day. */
function SignInNotice({ worker }: { worker: Worker }) {
  const { storage, host, state } = view();
  const signIn = expiringSignIn(worker);
  const key = hiddenUntilKey(worker.provider);
  if (!signIn || Date.now() < Number(storage.getItem(key))) return null;
  const { name, command, expiry } = signIn;
  const date = formatUserDateTime(expiry.endsAt, state.host, DATE_ONLY);

  return (
    <Box columnGap={2}>
      <Text color="warning">
        {expiry.ended
          ? `${name} sign-in may have ended. If tasks are refused, run ${command} in a terminal to sign in again.`
          : `${name} sign-in ends by ${date}. Run ${command} in a terminal to sign in again.`}
      </Text>
      <Action
        id={`sign-in-dismiss-${worker.provider}`}
        label="Dismiss"
        quiet
        onPress={() => {
          storage.setItem(key, String(Date.now() + HIDE_MS));
          host.redraw();
        }}
      />
    </Box>
  );
}

/** Which workers can't start tasks, and which sign-ins end soon. */
export function WorkerNotices() {
  const { workers } = view().state;

  return (
    <Box flexDirection="column">
      {workers.map(({ provider, readiness }) =>
        readiness?.ready === false ? (
          <Notice tone="error">
            <Text bold>
              {providerName(provider, workers)} can't start tasks
            </Text>
            <Text>{readiness.message}</Text>
          </Notice>
        ) : null,
      )}
      {workers.map((worker) => (
        <SignInNotice worker={worker} />
      ))}
    </Box>
  );
}
