import type { RenderChildren } from "claude-code";

import { Box } from "./elements.ts";

/** The columns a row's mark takes, which line its other lines up with its text. */
export const MARK_COLUMNS = 3;

/** The columns an icon takes within the gutter. */
export const ICON_COLUMNS = 2;

type MarkedProps = {
  /** A dot or icon before the text. */
  mark: RenderChildren;
  /** Center small dots in the whole gutter to leave one cell before the text. */
  dot?: boolean;
  /** The text takes several lines, so the mark stays on the first. */
  lines?: boolean;
  children?: RenderChildren;
};

/** A row that starts with a mark, in line with every other marked row. */
export const Marked = ({ mark, dot, lines = false, children }: MarkedProps) => (
  <Box alignItems={lines ? "flex-start" : "center"} flexGrow={1} flexShrink={1}>
    <Box
      width={MARK_COLUMNS}
      flexShrink={0}
      alignItems="center"
      justifyContent={dot ? "center" : "flex-start"}
      {...(lines ? { height: 1 } : {})}
    >
      <Box width={ICON_COLUMNS} justifyContent="center">
        {mark}
      </Box>
    </Box>
    {children}
  </Box>
);
