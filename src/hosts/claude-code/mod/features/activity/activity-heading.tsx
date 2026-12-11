import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";

type ActivityHeadingProps = {
  title: string;
  timestamp: string;
};

/** What happened, with its time at the row's end. */
export const ActivityHeading = ({ title, timestamp }: ActivityHeadingProps) => (
  <Box columnGap="sm" alignItems="center" flexGrow={1} flexShrink={1}>
    <Box flexGrow={1} flexShrink={1}>
      <Text weight="medium" wrap="truncate-end">
        {title}
      </Text>
    </Box>
    <Box flexShrink={0}>
      <Text dimColor size="footnote" tabular>
        {formatActivityTime(timestamp, view().state.host)}
      </Text>
    </Box>
  </Box>
);
