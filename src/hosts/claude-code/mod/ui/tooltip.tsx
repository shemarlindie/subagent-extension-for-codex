import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { view } from "./view.ts";

type TooltipProps = {
  /** Identifies the tooltip among its siblings and across drawings. */
  id: string;
  text: string;
  /** The control it describes. */
  children: RenderChildren;
};

/**
 * Softens the theme's text color, which fills the tooltip, to a light gray in
 * dark and a dark gray in light.
 */
const SOFTEN = "rgba(154, 154, 154, 0.283)";

/**
 * The text color is slightly see-through, so this solid layer under it hides
 * the rows. Its shade also brings the edge close to the fill in both themes.
 */
const BACKING = "#a0a0a0";

/**
 * Describes a control while the pointer is on it. It opens below, toward the
 * left, and covers what's there without moving it. The pane clips it, so the
 * control needs room on those sides. Only Desktop draws it. VS Code and mobile
 * already show an icon button's label.
 */
export function Tooltip({ id, text, children }: TooltipProps) {
  if (view().surface !== "desktop") return <Box>{children}</Box>;

  return (
    <Box key={`tooltip-${id}`} flexShrink={0}>
      {children}
      <Box
        position="absolute"
        top={1.75}
        right={0}
        display="none"
        hover={{ display: "flex" }}
        overflow="hidden"
        paddingX={0}
        paddingY={0}
        borderStyle="round"
        borderColor="inactive"
        backgroundColor={BACKING}
      >
        <Box backgroundColor="text">
          <Box
            height={1.3}
            alignItems="center"
            paddingX="xs"
            backgroundColor={SOFTEN}
          >
            <Text color="inverseText" size="footnote" wrap="truncate">
              {text}
            </Text>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
