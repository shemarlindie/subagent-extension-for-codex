/** What the host's plugin check found. */
export interface PluginInstallCheck {
  /** Whether the host has both the previous and renamed plugin IDs installed. False when it can't tell. */
  duplicate: boolean;
}
