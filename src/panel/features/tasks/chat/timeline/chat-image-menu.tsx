import { Menu } from "@base-ui/react/menu";

import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../../shared/components/menu-popup.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";

type ChatImageMenuProps = {
  download: () => void;
  /** Undefined where the host can't open files. */
  open?: () => void;
  /** The reason the last action failed. */
  note?: string;
};

/** Downloads or opens a generated image, from its card's corner like a visual's menu. */
export function ChatImageMenu({ download, open, note }: ChatImageMenuProps) {
  const label = open ? "Download or open" : "Download";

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
          <Menu.Item onClick={download}>Download PNG image</Menu.Item>
          {open && <Menu.Item onClick={open}>Open</Menu.Item>}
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
