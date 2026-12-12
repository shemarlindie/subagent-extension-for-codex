import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";

/** The columns a row's mark takes, which line its other lines up with its text. */
export const MARK_COLUMNS = 3;

/** The columns an icon takes, which center a dot on the icons around it. */
export const ICON_COLUMNS = 2;

type MarkedProps = {
  /** A dot or icon before the text. */
  mark: RenderChildren;
  /** The text takes several lines, so the mark stays on the first. */
  lines?: boolean;
  children?: RenderChildren;
};

/** A row that starts with a mark, in line with every other marked row. */
export const Marked = ({ mark, lines = false, children }: MarkedProps) => (
  <Box alignItems={lines ? "flex-start" : "center"} flexGrow={1} flexShrink={1}>
    <Box
      width={MARK_COLUMNS}
      flexShrink={0}
      alignItems="center"
      {...(lines ? { height: 1 } : {})}
    >
      <Box width={ICON_COLUMNS} justifyContent="center">
        {mark}
      </Box>
    </Box>
    {children}
  </Box>
);
