import type { ActivityGroup } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Marked } from "../../ui/marked.tsx";
import { view } from "../../ui/view.ts";

const DOTS: Record<ActivityGroup["state"], { color?: string }> = {
  running: { color: "suggestion" },
  completed: { color: "success" },
  failed: { color: "error" },
  warning: { color: "warning" },
  info: {},
};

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
    <Marked
      mark={
        <Text size="footnote" {...DOTS[state]} dimColor={state === "info"}>
          ●
        </Text>
      }
    >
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
