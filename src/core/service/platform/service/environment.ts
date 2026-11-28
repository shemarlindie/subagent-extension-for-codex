// Development scripts load this module in plain Node, so it imports only Node
// built-ins.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const prefix = "SUBAGENT_PLATFORM_";
const legacyPrefix = "SUBAGENT_EXTENSION_FOR_CODEX_";

/** Settings documented for users, which also keep their legacy names. */
type Setting =
  | "ALLOWED_ROOTS"
  | "CLAUDE_PATH"
  | "CONCURRENCY"
  | "DATA"
  | "FULL_EVENTS"
  | "IDLE_GRACE_MS"
  | "LOG_LEVEL"
  | "ORIGIN"
  | "TOKEN"
  | "URL";

/** Reads a documented setting. Its current name wins over the legacy one. */
export function setting(name: Setting, env: NodeJS.ProcessEnv = process.env) {
  return env[prefix + name] ?? env[legacyPrefix + name];
}

/** Unsets a documented setting under both names. */
export function clearSetting(
  name: Setting,
  env: NodeJS.ProcessEnv = process.env,
) {
  delete env[prefix + name];
  delete env[legacyPrefix + name];
}

/**
 * Whether a variable belongs to the service, under either prefix. Windows
 * reads variable names in any case, so the check ignores case.
 */
export function isServiceVariable(name: string) {
  const upper = name.toUpperCase();

  return upper.startsWith(prefix) || upper.startsWith(legacyPrefix);
}

let defaultDirectory: string | undefined;

export function dataDirectory(env: NodeJS.ProcessEnv = process.env) {
  const configured = setting("DATA", env);
  if (configured) return resolve(configured);

  // Chosen once per process, so a directory created later can't move the
  // token protection and folder guard away from the state already in use.
  defaultDirectory ??= chooseDefaultDirectory();

  return defaultDirectory;
}

function chooseDefaultDirectory() {
  const shared = join(homedir(), ".local", "share");
  const current = join(shared, "subagent-platform");
  const legacy = join(shared, "subagent-extension-for-codex");

  // An older release's proxy still looks in the legacy directory, so an
  // install that has only that one keeps it.
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}
