import type { RenderChildren } from "claude-code";

import { READING_POSITION } from "../runtime/chat-reader.ts";
import { Action } from "../ui/action.tsx";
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

/** A one-time jump on long pages. The terminal keeps the header in view. */
function BackToTop() {
  const { event, host } = view();
  if (event.surface !== "desktop" || !event.props.scroll.offset) return null;

  return (
    <Box justifyContent="center">
      <Action
        id="back-to-top"
        label="Back to top"
        quiet
        icon="up"
        onPress={() => host.scrollTo("start")}
      />
    </Box>
  );
}

/** Desktop scrolls the whole page. The terminal scrolls the body alone. */
export function Frame({ header, children, footer }: FrameProps) {
  const { event } = view();
  const desktop = event.surface === "desktop";
  // Place notices where this page opens, near the controls that act on it.
  const noticesFirst = desktop && !footer;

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
        {desktop && <ReadingPosition />}
        <PanelError />
        {header}
        {noticesFirst && <Notices />}
        <Box flexDirection="column" flexGrow={1} overflowY="scroll">
          {!desktop && <ReadingPosition />}
          {children}
        </Box>
        {!noticesFirst && <Notices />}
        {footer || <BackToTop />}
      </Box>
    </Box>
  );
}

/** A temporary scroll target at the row the reader left. */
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
