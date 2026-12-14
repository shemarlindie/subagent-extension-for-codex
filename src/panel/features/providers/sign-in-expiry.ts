import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../shared/utils/user-date-time.ts";
import type { Worker } from "./types.ts";

/** Claude Code starts warning this long before a sign-in ends. */
export const SIGN_IN_WARNING_MS = 10 * 86_400_000;

type SignInExpiry = {
  /** When the sign-in ends, as an ISO 8601 instant. */
  endsAt: string;
  ended: boolean;
};

/**
 * Whether to warn about a sign-in ending at `expiresAt`, following Claude
 * Code's own warning. Undefined when unknown or more than 10 days away.
 */
export function signInExpiry(
  expiresAt: string | undefined,
  now = Date.now(),
): SignInExpiry | undefined {
  if (!expiresAt) return;
  const endsAt = Date.parse(expiresAt);
  // An unparsable date fails this check too.
  if (!(endsAt - now <= SIGN_IN_WARNING_MS)) return;

  return { endsAt: expiresAt, ended: endsAt <= now };
}

/** A ready worker's sign-in that ends soon, and the command that renews it. */
export function expiringSignIn(worker: Worker) {
  const metadata = providerMetadata(worker.provider, worker.metadata);

  const expiry = worker.readiness?.ready
    ? signInExpiry(worker.readiness.credential_expires_at)
    : undefined;

  return metadata?.signInCommand && expiry
    ? { name: metadata.displayName, command: metadata.signInCommand, expiry }
    : undefined;
}

export const hiddenUntilKey = (provider: string) =>
  `dw_sign_in_expiry_hidden_until:${provider}`;

/** How long dismissing the warning hides it. */
export const HIDE_MS = 86_400_000;

/** Lead-in to the sign-in command, dated in the host's time zone. */
export function signInWarning(
  { name, expiry }: NonNullable<ReturnType<typeof expiringSignIn>>,
  host: UserDateTimePreferences,
) {
  if (expiry.ended) {
    return `${name} sign-in may have ended. If tasks are refused, run`;
  }

  const date = formatUserDateTime(expiry.endsAt, host, {
    hour: undefined,
    minute: undefined,
    second: undefined,
    timeZoneName: undefined,
  });

  return `${name} sign-in ends by ${date}. Run`;
}
