import { Menu } from "@base-ui/react/menu";
import { useRef, useState } from "react";

import type {
  FolderDecision,
  FolderTrust,
  TrustPrompt,
} from "../../../core/shared/projects/folder-trust.ts";
import { useController } from "../../app/state/controller-context.tsx";
import { buttonClass } from "../../shared/components/button/button.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { errorMessage } from "../../shared/utils/error-message.ts";
import { FolderTrustDialog } from "./folder-trust-dialog.tsx";
import { projectDisplayName } from "./selectors.ts";
import type { Project } from "./types.ts";

interface ProjectActionsMenuProps {
  project: Project;
  hasCodex: boolean;
  disabled: boolean;
}

export function ProjectActionsMenu({
  project,
  hasCodex,
  disabled,
}: ProjectActionsMenuProps) {
  const controller = useController();
  const { repository } = project;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FolderTrust>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  async function read() {
    const current = ++request.current;
    setOpen(true);
    setState(undefined);
    setError(undefined);

    try {
      const result = await controller.tool<FolderTrust>(
        "app_read_folder_trust",
        { provider: "codex", repository },
      );

      if (request.current === current) setState(result);
    } catch (failure) {
      if (request.current === current) setError(errorMessage(failure));
    }
  }

  function close() {
    request.current++;
    setOpen(false);
  }

  async function save(decision: FolderDecision) {
    setSaving(true);
    setError(undefined);

    try {
      const result = await controller.tool<TrustPrompt>(
        "app_write_folder_trust",
        { provider: "codex", ...decision },
      );

      setState(result.folder_trust);
      if (result.error) setError(result.error);
      else setOpen(false);
    } catch (failure) {
      setState(undefined);
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          id={`project-actions-${encodeURIComponent(repository)}`}
          ref={trigger}
          disabled={disabled}
          className={buttonClass("ghost", { className: "toolbar-icon-button" })}
          aria-label={`Actions for ${projectDisplayName(project)}`}
        >
          <Icon name="more-horizontal" size={16} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            align="end"
            sideOffset={2}
            className="menu-positioner"
          >
            <Menu.Popup className="menu-popup">
              {hasCodex && project.kind === "repository" && (
                <Menu.Item className="menu-item" onClick={() => void read()}>
                  Codex folder trust…
                </Menu.Item>
              )}
              <Menu.Item
                className="menu-item"
                onClick={() => controller.projects.remove(project)}
              >
                Remove project
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {open && (
        <FolderTrustDialog
          repository={repository}
          state={state}
          error={error}
          busy={saving}
          onCancel={close}
          onRetry={() => void read()}
          restoreFocus={() => trigger.current}
          onChoose={(decision) => void save(decision)}
        />
      )}
    </>
  );
}
