import type { RenderChildren } from "claude-code";

import { READING_POSITION } from "../runtime/chat-reader.ts";
import { Box } from "../ui/elements.ts";
import { PopoverRoom } from "../ui/popover.tsx";
import { contentColumns, sectionGap, view } from "../ui/view.ts";
import { hasNotices, Notices, PanelError } from "./notices.tsx";

/** The widest a page gets, so a row's two ends stay near each other. */
const PAGE_COLUMNS = 100;

/** Room for the focus ring of a field at the pane's top edge, which clips it. */
const FOCUS_RING_ROOM = 0.2;

type FrameProps = {
  header: RenderChildren;
  /** The header's height, which its place keeps while it floats. */
  headerRows: number;
  children: RenderChildren;
  /** Rests the content on the footer when it doesn't fill the pane. */
  fromEnd?: boolean;
  /** Sits at the pane's end. */
  footer?: RenderChildren;
  /** The footer's usual height, which its place keeps while it floats. */
  footerRows?: number;
  /** Shows over the content's end while the user reads further up. */
  above?: RenderChildren;
};

/**
 * A page whose header and footer stay in view while its content scrolls. The
 * terminal scrolls the content alone. The desktop app scrolls the whole page,
 * so there they float at the edges of the pane's window, which each scroll
 * redraws. They come first so the content's popovers open over them.
 */
export function Frame({
  header,
  headerRows,
  children,
  fromEnd = false,
  footer,
  footerRows = 0,
  above,
}: FrameProps) {
  const { event } = view();
  const { scroll } = event.props;
  const desktop = event.surface === "desktop";
  const headerFloats = desktop && scroll.offset > 0;
  const notices = hasNotices() && <Notices />;
  const footerFloats = desktop && Boolean(above || notices);

  return (
    <Box justifyContent="center">
      <Box
        flexDirection="column"
        gap={sectionGap()}
        width={Math.min(contentColumns(), PAGE_COLUMNS)}
        {...(desktop
          ? { minHeight: scroll.bodyRows, paddingTop: FOCUS_RING_ROOM }
          : {})}
      >
        {headerFloats && (
          <FloatingTop row={scroll.offset}>
            <PanelError />
            {header}
          </FloatingTop>
        )}
        {footerFloats && (
          <FloatingBottom row={scroll.offset + scroll.bodyRows}>
            {above}
            {notices}
            {footer}
          </FloatingBottom>
        )}
        {!headerFloats && <PanelError />}
        <Box
          flexDirection="column"
          flexShrink={0}
          {...(desktop ? { height: headerRows } : {})}
        >
          {!headerFloats && header}
        </Box>
        <Box
          flexDirection="column"
          flexGrow={1}
          overflowY="scroll"
          {...(desktop && fromEnd ? { justifyContent: "flex-end" } : {})}
        >
          <ReadingPosition />
          {children}
        </Box>
        {!footerFloats && above}
        {!footerFloats && notices}
        {footer &&
          (footerFloats ? <Box height={footerRows} flexShrink={0} /> : footer)}
        {!footer && <PopoverRoom />}
      </Box>
    </Box>
  );
}

/**
 * How far a floating edge reaches past the window's, whose place is known only
 * to the nearest row.
 */
const OVERLAP_ROWS = 2;

/** One row of padding, in the units padding counts in. */
const ROW_PADDING = 2;

type FloatingProps = {
  /** The page's row that the window starts or ends at. */
  row: number;
  children: RenderChildren;
};

/** Content drawn over the page from the top of the pane's window. */
const FloatingTop = ({ row, children }: FloatingProps) => {
  const overlap = Math.min(row, OVERLAP_ROWS);

  return (
    <Box
      position="absolute"
      top={row - overlap}
      left={0}
      right={0}
      flexDirection="column"
      gap="xs"
      paddingTop={overlap * ROW_PADDING + FOCUS_RING_ROOM}
      paddingBottom={1}
      backgroundColor="clawd_background"
    >
      {children}
    </Box>
  );
};

/** Content drawn over the page down to the end of the pane's window. */
const FloatingBottom = ({ row, children }: FloatingProps) => (
  <Box position="absolute" top={row} left={0} right={0}>
    <Box
      position="absolute"
      bottom={-1}
      left={0}
      right={0}
      flexDirection="column"
      gap="xs"
      paddingTop="xs"
      paddingBottom={ROW_PADDING}
      backgroundColor="clawd_background"
    >
      {children}
    </Box>
  </Box>
);

/** A temporary scroll target at the row the task list covered. */
function ReadingPosition() {
  const { restoreRow } = view().reader;

  return restoreRow === undefined ? null : (
    <Box
      key={READING_POSITION}
      position="absolute"
      top={restoreRow}
      height={1}
    />
  );
}
