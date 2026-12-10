import type { MessageAttachment } from "../../../../../core/shared/attachments/model.ts";
import type { ActivityGroup } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { activityRow } from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { CommandText } from "../chat/message.tsx";
import { PlanSteps } from "../chat/plan.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { ActivityContent } from "./activity-content.tsx";
import { EventBody, EventDetails } from "./event-details.tsx";

const DOTS: Record<ActivityGroup["state"], { color?: string }> = {
  running: { color: "suggestion" },
  completed: { color: "success" },
  failed: { color: "error" },
  warning: { color: "warning" },
  info: {},
};

/** The columns a heading's dot, clock and gaps take. */
const HEADING_CHROME = 14;

type ActivityGroupRowProps = {
  group: ActivityGroup;
  timestamp: string;
  span?: { start: number; end: number | null };
  /** The attachments of each message the row shows. */
  attachments?: MessageAttachment[][];
  /** The row's thinking is still going. */
  thinking: boolean;
  /** The task's runtime, given only to the row that reports its completion. */
  runtimeMs?: number;
};

/**
 * One Activity row: what happened, its text and numbers. Pressing its heading
 * shows the recorded events.
 */
export function ActivityGroupRow({
  group,
  timestamp,
  span,
  attachments,
  thinking,
  runtimeMs,
}: ActivityGroupRowProps) {
  const { state, local, event } = view();

  const row = activityRow(group, { span, runtimeMs, preferences: state.host });
  const key = `open:debug:${group.id}`;
  const open = local.get(key, false);
  const elapsed = thinking && span ? Date.now() - span.start : 0;

  const heading = [
    row.title,
    group.childAgent,
    row.badge,
    ...(elapsed >= 1000 ? [formatDuration(elapsed)] : []),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Box key={`activity-${group.id}`} flexDirection="column">
      <Button
        key={`activity-heading-${group.id}`}
        label={heading}
        plain
        onPress={() => local.toggle(key)}
      >
        <Text>
          <Text {...DOTS[group.state]}>● </Text>
          <Text bold>
            {clip(heading, event.props.bodyColumns - HEADING_CHROME)}
          </Text>
          <Text dimColor>
            {"  "}
            {formatActivityTime(timestamp, state.host)}
          </Text>
        </Text>
      </Button>
      <Box flexDirection="column" paddingLeft={2}>
        {row.users.map(({ text }) => (
          <CommandText text={text} />
        ))}
        {row.summary &&
          (row.parentMessage || row.responseSummary ? (
            <WorkerMarkdown text={row.summary} />
          ) : (
            <Text dimColor wrap="truncate-end">
              {row.summary}
            </Text>
          ))}
        {row.preview && <EventBody event={row.preview} />}
        {attachments?.map((list) => (
          <MessageAttachments
            taskId={group.events[0].task_id}
            attachments={list}
          />
        ))}
        {row.plan && row.plan.steps.length > 0 && (
          <PlanSteps
            steps={row.plan.steps}
            {...(row.plan.changed ? { only: row.plan.changed } : {})}
          />
        )}
        {row.stats.map((text) => (
          <Text dimColor>{text}</Text>
        ))}
        {row.startedResponse && <Text dimColor>Started a response...</Text>}
        {row.content.map((item) => (
          <ActivityContent
            id={`activity:${item.id}`}
            content={item.content}
            markdown={item.markdown}
          />
        ))}
        {open && (
          <Disclosure
            id={`debug:${group.id}`}
            title={`Debug details · ${group.events.length} ${group.events.length === 1 ? "event" : "events"}`}
            initiallyOpen
            content={() => (
              <EventDetails events={group.events} rawOnly={row.showsOwnText} />
            )}
          />
        )}
      </Box>
    </Box>
  );
}
