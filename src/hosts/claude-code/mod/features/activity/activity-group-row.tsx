import type { MessageAttachment } from "../../../../../core/shared/attachments/model.ts";
import type { ActivityGroup } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { activityRow } from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import { Card } from "../../ui/card.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { MarkedRowButton, RowBody } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { CommandText } from "../chat/message.tsx";
import { PlanSteps } from "../chat/plan.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { ActivityContent } from "./activity-content.tsx";
import { ActivityHeading } from "./activity-heading.tsx";
import { EventBody, EventDetails } from "./event-details.tsx";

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
  const { state, local } = view();

  const row = activityRow(group, { span, runtimeMs, preferences: state.host });
  const key = `open:debug:${group.id}`;
  const open = local.get(key, false);
  const elapsed = thinking && span ? Date.now() - span.start : 0;

  const title = [row.title, group.childAgent].filter(Boolean).join(" · ");

  const badge = [
    row.badge,
    ...(elapsed >= 1000 ? [formatDuration(elapsed)] : []),
  ]
    .filter(Boolean)
    .join(" · ");

  const heading = [title, badge].filter(Boolean).join(" · ");

  return (
    <Box key={`activity-${group.id}`} flexDirection="column">
      <MarkedRowButton
        id={`activity-heading-${group.id}`}
        label={heading}
        mark={<Dot tone={group.state} />}
        onPress={() => local.toggle(key)}
      >
        <ActivityHeading
          title={title}
          badge={badge}
          quiet={group.kind === "status" || row.quietThinking}
          timestamp={timestamp}
        />
      </MarkedRowButton>
      <RowBody>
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
        {row.stats.length > 0 && <Help>{row.stats.join(" · ")}</Help>}
        {row.startedResponse && <Help>Started a response…</Help>}
        {row.content.map((item) => (
          <ActivityContent
            id={`activity:${item.id}`}
            content={item.content}
            markdown={item.markdown}
          />
        ))}
        {open && (
          <Box flexDirection="column" paddingTop="xs">
            <Card>
              <Help>
                {group.events.length}{" "}
                {group.events.length === 1 ? "event" : "events"}
              </Help>
              <EventDetails events={group.events} rawOnly={row.showsOwnText} />
            </Card>
          </Box>
        )}
      </RowBody>
    </Box>
  );
}
