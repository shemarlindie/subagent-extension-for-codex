import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

const folderScript = `try
  set selectedFolder to choose folder with prompt "Choose a folder to add to Delegated Work"
  return POSIX path of selectedFolder
on error number -128
  return ""
end try`;

// A POSIX path can contain a newline, but never a null byte.
const filesScript = `try
 set selections to choose file with prompt "Choose attachments for Delegated Work" with multiple selections allowed
 set paths to {}
 repeat with picked in selections
  set end of paths to POSIX path of picked
 end repeat
 set AppleScript's text item delimiters to character id 0
 return paths as text
on error number -128
 return ""
end try`;

let pending = false;
const nativePicker = { platform: process.platform as string, execute };

/** Runs on the service host. Selection alone never grants repository access. */
export async function browseProject(options = nativePicker) {
  const repository = await pick(folderScript, options);

  return { repository: repository || null };
}

/** Returns only names selected on the local machine. The session reads each file. */
export async function browseFiles(options = nativePicker) {
  const paths = await pick(filesScript, options);

  return paths ? paths.split("\0") : [];
}

async function pick(script: string, options: typeof nativePicker) {
  if (options.platform !== "darwin") {
    throw new Error(
      script === folderScript
        ? "Folder browsing is available on macOS. Enter an absolute folder path instead."
        : "File browsing is available on macOS. Enter a path instead.",
    );
  }

  if (pending) {
    throw new Error("A picker is already open.");
  }

  pending = true;

  try {
    const { stdout } = await options.execute(
      "/usr/bin/osascript",
      ["-e", script],
      {
        timeout: 120000,
        maxBuffer: 131072,
      },
    );

    // osascript appends one line ending; preserve spaces in directory names.
    return stdout.replace(/\n$/, "");
  } finally {
    pending = false;
  }
}
