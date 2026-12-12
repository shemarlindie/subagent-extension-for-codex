import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";
import { isTerminal, openPopover, setPopover, view } from "./view.ts";

/** The rows a popover may need below its button. */
const ROOM_ROWS = 14;

type PopoverProps = {
  id: string;
  width: number;
  /** The button's side the popover lines up with. */
  align?: "left" | "right";
  /** The button that opens it. */
  trigger: RenderChildren;
  content: () => RenderChildren;
};

/**
 * Content a button opens. It floats over the page, except on the terminal,
 * which paints what follows over it. One is open at a time, and any press
 * closes it.
 */
export function Popover({
  id,
  width,
  align = "right",
  trigger,
  content,
}: PopoverProps) {
  const { event } = view();

  return (
    <Box
      flexDirection="column"
      alignItems={align === "left" ? "flex-start" : "flex-end"}
      flexShrink={0}
    >
      {trigger}
      {openPopover() === id && (
        <Box
          flexDirection="column"
          borderStyle="round"
          backgroundColor="userMessageBackground"
          width={Math.min(width, event.props.bodyColumns)}
          paddingX="xs"
          paddingY="xs"
          {...(isTerminal()
            ? {}
            : { position: "absolute", top: 1.7, [align]: 0 })}
        >
          {content()}
        </Box>
      )}
    </Box>
  );
}

/** Opens a popover, or closes it when it was open as this was drawn. */
export function popoverToggle(id: string) {
  const open = openPopover() === id;

  return () => setPopover(open ? undefined : id);
}

/** Room under the page for an open popover, which the pane cuts at its end. */
export function PopoverRoom() {
  if (isTerminal() || !openPopover()) return null;

  return <Box height={ROOM_ROWS} />;
}
