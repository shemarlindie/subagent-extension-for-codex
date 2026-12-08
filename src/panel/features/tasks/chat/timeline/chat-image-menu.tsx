import { Menu } from "@base-ui/react/menu";
import { useState } from "react";

import type { FilePage } from "../../../../../core/shared/attachments/model.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../../shared/components/menu-popup.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { fileName } from "../../../file-preview/file-format.ts";
import { useHostFileOpener } from "../../shared/use-task-file-opener.ts";

type ChatImageMenuProps = {
  /** The path the tool recorded, which names the file and opens it. */
  path: string;
  /** The image the card loaded, which Download saves. */
  page: Pick<FilePage, "content" | "mime_type">;
};

/**
 * Downloads a generated image, or opens it where the host can open files,
 * from its card's corner like a visual's menu. A failed save shows its reason.
 */
export function ChatImageMenu({ path, page }: ChatImageMenuProps) {
  const controller = useController();
  const openHostFile = useHostFileOpener();
  const [note, setNote] = useState<string>();
  const label = openHostFile ? "Download or open" : "Download";

  async function download() {
    setNote(undefined);

    const bytes = Uint8Array.from(atob(page.content ?? ""), (char) =>
      char.charCodeAt(0),
    );

    try {
      const saved = await controller.transport.saveFile(
        new File([bytes], fileName(path), { type: page.mime_type }),
      );

      if (saved === "unsupported") setNote("This host can't save files.");
    } catch (error) {
      setNote(errorMessage(error));
    }
  }

  return (
    <>
      <Menu.Root>
        <TooltipWrapper label={label}>
          <Menu.Trigger
            className={buttonClass("default", { className: "chat-card-menu" })}
            aria-label={label}
          >
            <Icon name="download" size={14} />
          </Menu.Trigger>
        </TooltipWrapper>
        <MenuPopup>
          <Menu.Item onClick={() => void download()}>
            Download PNG image
          </Menu.Item>
          {openHostFile && (
            <Menu.Item onClick={() => void openHostFile(path)}>Open</Menu.Item>
          )}
        </MenuPopup>
      </Menu.Root>
      {note && (
        <p className="chat-card-note form-error" role="alert">
          {note}
        </p>
      )}
    </>
  );
}
