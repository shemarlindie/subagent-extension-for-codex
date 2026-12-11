import type { ActivityGroup } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { Dot } from "../../ui/dot.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Marked } from "../../ui/marked.tsx";
import { view } from "../../ui/view.ts";

type ActivityHeadingProps = {
  title: string;
  state: ActivityGroup["state"];
  timestamp: string;
};

/** What happened, with its state as a dot and its time at the row's end. */
export const ActivityHeading = ({
  title,
  state,
  timestamp,
}: ActivityHeadingProps) => (
  <Box columnGap="sm" alignItems="center" flexGrow={1} flexShrink={1}>
    <Marked mark={<Dot tone={state} />}>
      <Text weight="medium" wrap="truncate-end">
        {title}
      </Text>
    </Marked>
    <Box flexShrink={0}>
      <Text dimColor size="footnote" tabular>
        {formatActivityTime(timestamp, view().state.host)}
      </Text>
    </Box>
  </Box>
);
