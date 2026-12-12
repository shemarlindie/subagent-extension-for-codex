import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The names this package goes by: the dev checkout and the Codex release use
 * the first, and the Claude Code release the second.
 */
const packageNames = [
  "subagent-extension-for-codex",
  "@subagent-platform/claude-code-plugin",
];

/** Default service port. */
export const defaultPort = 17317;

function isPackageManifest(path: string) {
  try {
    return packageNames.includes(JSON.parse(readFileSync(path, "utf8")).name);
  } catch {
    // Missing or unreadable manifests belong to directories between the module and the package.
    return false;
  }
}

/**
 * The package root above a module: the nearest directory whose package.json
 * has one of this package's names. It holds for source modules, built entries
 * and bundle chunks alike, and never depends on the working directory.
 */
export function findPackageRoot(moduleUrl: string | URL) {
  const start = dirname(fileURLToPath(moduleUrl));

  for (let directory = start; ; directory = dirname(directory)) {
    if (isPackageManifest(join(directory, "package.json"))) return directory;

    if (dirname(directory) === directory) {
      throw new Error(
        `No ${packageNames.join(" or ")} package.json found above ${start}; the installation is incomplete`,
      );
    }
  }
}

export const installRoot = findPackageRoot(import.meta.url);

/** A path inside the installed package. */
export function packagePath(...segments: string[]) {
  return join(installRoot, ...segments);
}

/** Reads a file shipped with the package, naming it when the installation lacks it. */
export function readPackageFile(...segments: string[]) {
  try {
    return readFileSync(packagePath(...segments), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;

    throw new Error(
      `Missing package file ${segments.join("/")} in ${installRoot}`,
      { cause: error },
    );
  }
}

/** The installed package's version. package.json is the only version source. */
export const packageVersion: string = JSON.parse(
  readPackageFile("package.json"),
).version;

/** The service database, shared with the projects CLI. */
export function databasePath(data: string) {
  return join(data, "service.sqlite");
}
