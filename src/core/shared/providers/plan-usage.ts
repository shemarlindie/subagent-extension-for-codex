import type { ActivityRateLimitWindow } from "./activity/types.ts";

/** How much of the account's plan usage limits a provider last read as used. */
export interface PlanUsage {
  provider?: string;
  /** Fetch a new measurement at reset when the account does not guarantee a zero balance. */
  refresh_on_reset?: true;
  /** The subscription, such as `pro`, when the provider names it. */
  plan?: string;
  /** Each limit window, the shortest first. */
  windows: ActivityRateLimitWindow[];
  /** When the provider last read the quota successfully, in epoch milliseconds. */
  read_at?: number;
  /** The latest refresh failed and the windows are from the previous reading. */
  stale?: true;
}
