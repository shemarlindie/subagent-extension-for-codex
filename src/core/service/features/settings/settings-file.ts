import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { exportSettings } from "./settings-transfer.ts";
import { type Settings, type SettingsHost } from "./settings.ts";

export const settingsFileOutputSchema = z.object({ path: z.string() });

/** Saves only the caller's export. Neither contents nor destination come from the panel. */
export async function saveSettingsFile(
  settings: Settings,
  owner: string,
  host?: SettingsHost,
) {
  const { document } = exportSettings(settings, owner, host);
  const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const path = join(homedir(), `delegated-work-settings-${timestamp}Z.json`);

  // Exclusive creation protects existing files and symlinks from replacement.
  await writeFile(path, `${document}\n`, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });

  return { path };
}
