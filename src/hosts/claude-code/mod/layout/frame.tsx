import type { RenderChildren } from "claude-code";

import { Box } from "../ui/elements.ts";
import { contentColumns, sectionGap, view } from "../ui/view.ts";
import { Notices, PanelError } from "./notices.tsx";

/** The widest a page gets, so a row's two ends stay near each other. */
const PAGE_COLUMNS = 100;

/** Room for the focus ring of a field at the pane's top edge, which clips it. */
const FOCUS_RING_ROOM = 0.2;

type FrameProps = {
  header: RenderChildren;
  children: RenderChildren;
  /** Sits at the pane's end. */
  footer?: RenderChildren;
};

/** Desktop scrolls the whole page. The terminal scrolls the body alone. */
export function Frame({ header, children, footer }: FrameProps) {
  const { event } = view();
  const desktop = event.surface === "desktop";

  return (
    <Box justifyContent="center">
      <Box
        flexDirection="column"
        gap={sectionGap()}
        width={Math.min(contentColumns(), PAGE_COLUMNS)}
        {...(desktop
          ? {
              minHeight: event.props.scroll.bodyRows,
              paddingTop: FOCUS_RING_ROOM,
            }
          : {})}
      >
        <PanelError />
        {header}
        <Notices />
        <Box flexDirection="column" flexGrow={1} overflowY="scroll">
          {children}
        </Box>

        {footer}
      </Box>
    </Box>
  );
}
