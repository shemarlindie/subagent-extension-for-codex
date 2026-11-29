import { Popover } from "@base-ui/react/popover";

import type { GitState } from "../../../core/shared/tasks/model.ts";
import { CommandLine } from "../../shared/components/command-line/command-line.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { gitInitCommand, gitTag } from "./selectors.ts";

type ProjectGitIconProps = { git?: GitState; folder: string; name: string };

/**
 * A muted icon for a project with no commit. The note it opens is a popover,
 * so its command can be copied and touch screens can open it.
 */
export function ProjectGitIcon({ git, folder, name }: ProjectGitIconProps) {
  const tag = gitTag(git);
  if (!tag) return null;

  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={250}
        className="text-button muted project-git-icon"
        aria-label={`${tag} in ${name}`}
      >
        {git === "none" ? (
          <Icon name="git-off" size={14} />
        ) : (
          <Icon name="git-commit-off" size={13} />
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="tooltip-positioner" sideOffset={6}>
          <Popover.Popup
            className="tooltip-popup tooltip-popup-rich project-git-note"
            initialFocus={false}
          >
            {git === "none" ? (
              <>
                <p>
                  No Git repository. Tasks edit this folder directly, with no
                  worktrees or Git undo. Edits made by commands may not be
                  recorded.
                </p>
                <CommandLine
                  label="Set up Git"
                  command={gitInitCommand(folder)}
                />
              </>
            ) : (
              <p>
                No commits yet. Worktrees need a commit, so tasks edit this
                repository directly.
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
