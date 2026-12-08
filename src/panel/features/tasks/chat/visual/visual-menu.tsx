import { Menu } from "@base-ui/react/menu";
import { useEffect, useMemo, useRef, useState } from "react";

import { isImageVisual } from "../../../../../core/shared/tasks/visual.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { buttonClass } from "../../../../shared/components/button/button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../../shared/components/menu-popup.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { copyText } from "../../../../shared/utils/copy-text.ts";
import { errorMessage } from "../../../../shared/utils/error-message.ts";
import { writeClipboardText } from "../../../../shared/utils/write-clipboard.ts";
import type { OpenFileLink } from "../../../file-preview/markdown/file-link-context.ts";
import {
  visualPageFile,
  visualPngFile,
  visualRasterFile,
  type ShownVisual,
} from "./visual-export.ts";
import {
  base64Image,
  prepareRasterImage,
  prepareVisualImage,
  type RasterImage,
  type VisualImage,
} from "./visual-image.ts";

type VisualMenuProps = {
  item: ShownVisual;
  /** Opens a file in the host's viewer, when the host can. */
  openFile?: OpenFileLink;
};

/** A note about one version of the visual. */
type VersionNote = { file: string; text: string };

/** What the menu can make from a version: its code, a drawn PNG or an image. */
type Prepared = { text?: true; image?: VisualImage; raster?: RasterImage };

/** What the menu can make from a version, prepared when it first shows it. */
function prepare(item: ShownVisual): Prepared {
  if (isImageVisual(item.mime_type)) {
    return { raster: base64Image(item.mime_type, item.content) };
  }

  return {
    text: true,
    image: prepareVisualImage(item.content),
    raster: prepareRasterImage(item.content),
  };
}

/**
 * Copies or saves a visual. Saved pages and drawn PNGs carry the panel's
 * theme at the click, and an image visual or a raster image in HTML saves as
 * its own image. An image visual also opens in the host's viewer where the
 * host can open files. A declined save shows nothing, since a cancelled
 * dialog looks the same.
 */
export function VisualMenu({ item, openFile }: VisualMenuProps) {
  const controller = useController();
  const [open, setOpen] = useState(false);
  // The version the menu showed last, so its items stay while it closes.
  const [shown, setShown] = useState<ShownVisual>();
  const [note, setNote] = useState<VersionNote>();
  // A new version must not inherit the previous one's checkmark or note.
  const [copiedFile, setCopiedFile] = useState<string>();
  const copied = copiedFile === item.file;
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Only the latest action shows its outcome, whichever finishes last.
  const latestAction = useRef(0);

  useEffect(
    () => () => {
      latestAction.current++;
      clearTimeout(resetTimer.current);
    },
    [],
  );

  /** Starts an action and returns whether it's still the latest. */
  function startAction() {
    const action = ++latestAction.current;
    setNote(undefined);

    return () => action === latestAction.current;
  }

  async function copy() {
    const { file, content: code } = item;
    const latest = startAction();

    const copied = await copyText(code, writeClipboardText, (error) => {
      if (latest()) controller.report(error);
    });

    if (!copied || !latest()) return;

    setCopiedFile(file);
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopiedFile(undefined), 1500);
  }

  /** Saves the file, built at the click in the panel's theme then. */
  async function save(file: (root: Element) => File | Promise<File>) {
    const version = item.file;
    const latest = startAction();
    let text: string | undefined;

    try {
      const result = await controller.transport.saveFile(
        await file(document.documentElement),
      );

      if (result === "unsupported") text = "This host can't save files.";
    } catch (error) {
      text = errorMessage(error);
    }

    if (text && latest()) setNote({ file: version, text });
  }

  // Prepared when the menu first shows a version, so the image items appear
  // only when the file can be made.
  const menuItem = open ? item : shown;

  const { text, image, raster } = useMemo<Prepared>(
    () => (menuItem ? prepare(menuItem) : {}),
    [menuItem],
  );

  function toggle(next: boolean) {
    setOpen(next);
    if (!next) setShown(item);
  }

  const isImage = isImageVisual(item.mime_type);
  // HTML and SVG run only in the sandboxed frame, so only images open.
  const openImage = isImage ? openFile : undefined;
  let actions = "Download or copy";
  if (isImage) actions = openImage ? "Download or open" : "Download";

  const label = copied ? "Copied" : actions;

  return (
    <>
      <Menu.Root open={open} onOpenChange={toggle}>
        <TooltipWrapper label={label}>
          <Menu.Trigger
            className={buttonClass("default", { className: "chat-card-menu" })}
            aria-label={label}
          >
            <Icon name={copied ? "check" : "download"} size={14} />
          </Menu.Trigger>
        </TooltipWrapper>
        <MenuPopup>
          {text && (
            <>
              <Menu.Item onClick={() => void copy()}>Copy code</Menu.Item>
              <Menu.Separator />
              <Menu.Item
                onClick={() => void save((root) => visualPageFile(item, root))}
              >
                Download HTML page
              </Menu.Item>
            </>
          )}
          {image && (
            <Menu.Item
              onClick={() =>
                void save((root) =>
                  visualPngFile(item, image.svg, image.size, root),
                )
              }
            >
              Download PNG image
            </Menu.Item>
          )}
          {raster && (
            <Menu.Item
              onClick={() => void save(() => visualRasterFile(item, raster))}
            >
              Download {raster.label} image
            </Menu.Item>
          )}
          {openImage && (
            <Menu.Item onClick={() => void openImage(item.path)}>
              Open
            </Menu.Item>
          )}
        </MenuPopup>
      </Menu.Root>
      {note?.file === item.file && (
        <p className="chat-card-note form-error" role="alert">
          {note.text}
        </p>
      )}
    </>
  );
}
