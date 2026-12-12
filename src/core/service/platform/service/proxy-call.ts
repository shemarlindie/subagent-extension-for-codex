/**
 * How long a proxied call may take: the folder picker waits for the user,
 * and message and update reads wait as long as they were asked to, plus a
 * margin.
 */
export function serviceTimeout(name: string, args: Record<string, unknown>) {
  if (name === "app_browse_project") return 150000;

  if (name === "list_messages") {
    return Math.min(Number(args.wait_seconds) || 0, 50) * 1000 + 10000;
  }

  if (name === "app_wait_for_updates") {
    return Math.min(Number(args.wait_ms) || 0, 25000) + 10000;
  }

  return 30000;
}

/**
 * Forwards the directory hint. An older service with the same API version can
 * still serve the proxy while it drains, and it reads only
 * `X-Codex-Host-Directory`, so the proxy sends both names until the API
 * version changes.
 */
export function hostDirectoryHeaders(
  directory?: string,
): Record<string, string> {
  if (!directory) return {};
  const value = encodeURIComponent(directory);

  return { "X-Host-Directory": value, "X-Codex-Host-Directory": value };
}
