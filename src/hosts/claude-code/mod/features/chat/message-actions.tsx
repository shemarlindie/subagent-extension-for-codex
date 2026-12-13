import type { RenderElement } from "claude-code";

import type { LocalState } from "../../runtime/local-state.ts";
import { Box } from "../../ui/elements.ts";
import { isRoomy, openPopover, view } from "../../ui/view.ts";

const FOCUSED_ACTION = "preview:messageAction";

/** Redraw when focus enters or leaves a message action. */
export function focusMessageAction(local: LocalState, element?: string) {
  const key =
    element?.startsWith("copy-sent-") ||
    element?.startsWith("copy-response-") ||
    element?.startsWith("menu-turn-")
      ? element
      : undefined;

  if (local.get<string | undefined>(FOCUSED_ACTION, undefined) !== key) {
    local.set(FOCUSED_ACTION, key);
  }
}

type MessageActionsProps = {
  copyKey: string;
  menuId?: string;
  children: RenderElement;
};

/** Reveal the controls under a keyed message on hover or keyboard focus. */
export function MessageActions({
  copyKey,
  menuId,
  children,
}: MessageActionsProps) {
  const { event, local } = view();
  if (event.surface !== "desktop") return children;

  const focus = local.get<string | undefined>(FOCUSED_ACTION, undefined);

  const focused =
    event.props.isFocused &&
    (focus === copyKey || (menuId && focus === `menu-${menuId}`));

  const open = menuId && openPopover() === menuId;
  // Sent messages reserve 38 px, with 4 px above the controls and 14 px below.
  // Turn details need a second line in narrow panes.
  const outcomeRows = isRoomy() ? 1.4 : 2;
  const rows = menuId ? outcomeRows : 1.9;

  // Clip the idle row to keep its buttons in the tab order. The host can round
  // offsets to whole rows. An open menu needs to extend past the row.
  return (
    <Box height={rows} overflow={open ? "visible" : "hidden"}>
      <Box
        position="absolute"
        left={0}
        right={0}
        bottom={focused || open ? 0 : Math.ceil(rows)}
        hover={{ bottom: 0 }}
        paddingBottom={menuId ? 0 : 1.4}
        flexDirection="column"
      >
        {children}
      </Box>
    </Box>
  );
}
