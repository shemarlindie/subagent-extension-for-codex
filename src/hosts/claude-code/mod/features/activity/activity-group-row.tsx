import { contentText } from "../../../../../core/shared/providers/activity/content-text.ts";
import type { ActivityGroupState } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import { currentPlanStep } from "../../../../../core/shared/tasks/plan.ts";
import {
  activityRow,
  type ActivityGroupProps,
} from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { eventBody } from "../../../../../panel/features/tasks/activity/event-fields.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { IconName } from "../../ui/icon.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { oneLine } from "../../ui/text.ts";
import { liveTime, view } from "../../ui/view.ts";

export const STATE_ICONS: Record<ActivityGroupState, IconName> = {
  running: "progress",
  completed: "done",
  failed: "alert",
  warning: "alert",
  info: "current",
};

/** What a row and its page say about a group of events. */
export function groupHeading({
  group,
  timestamp,
  attachments,
  span,
  thinking,
  runtimeMs,
}: ActivityGroupProps) {
  const { host } = view().state;
  const row = activityRow(group, { span, runtimeMs, preferences: host });
  const elapsed = thinking && span ? liveTime() - span.start : 0;

  return {
    group,
    attachments,
    row,
    title: [row.title, group.childAgent].filter(Boolean).join(" · "),
    time: formatActivityTime(timestamp, host),
    elapsed: elapsed >= 1000 ? formatDuration(elapsed) : undefined,
  };
}

type Row = ReturnType<typeof activityRow>;

/** The row's first text: a message, target, result or reply. */
function firstLine(row: Row) {
  const preview = row.preview && eventBody(row.preview).preview?.text;

  const reply = row.content
    .map((item) => contentText(item.content))
    .find(Boolean);

  const text =
    row.users[0]?.text ??
    row.summary ??
    preview ??
    reply ??
    (row.plan && currentPlanStep(row.plan.steps)?.content) ??
    row.stats[0] ??
    (row.startedResponse ? "Started a response…" : undefined);

  return text && oneLine(text);
}

type ActivityGroupRowProps = ActivityGroupProps & { onPress: () => unknown };

/** One Activity row: what happened, its first line and its time. */
export function ActivityGroupRow({ onPress, ...props }: ActivityGroupRowProps) {
  const { group, row, title, time, elapsed } = groupHeading(props);
  const child = group.childLifecycle !== undefined;

  return (
    <NavRow
      id={`activity-${group.id}`}
      label={title}
      icon={child ? "agent" : STATE_ICONS[group.state]}
      subtitle={firstLine(row)}
      detail={[group.state === "failed" && "Failed", elapsed, time]
        .filter(Boolean)
        .join(" · ")}
      onPress={onPress}
    />
  );
}
