import { contentText } from "../../../../../core/shared/providers/activity/content-text.ts";
import type { ActivityGroupState } from "../../../../../core/shared/tasks/activity/activity-events.ts";
import {
  activityRow,
  type ActivityGroupProps,
} from "../../../../../panel/features/tasks/activity/activity-row.ts";
import { formatActivityTime } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { eventBody } from "../../../../../panel/features/tasks/activity/event-fields.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { IconName } from "../../ui/icon.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";

/** Enough for a row's one line, without spending the drawing's text on it. */
const SUBTITLE_CHARS = 160;

/** How many rows one drawing shows before the reader asks for more. */
const SHOWN_ROWS = 60;

/** The newest rows of a list, and a way to show more of the older ones. */
export function rowPage<T>(key: string, rows: T[]) {
  const { local } = view();
  const shown = local.get(key, SHOWN_ROWS);
  const first = Math.max(0, rows.length - shown);

  return {
    rows: rows.slice(first),
    earlier: first > 0 ? () => local.set(key, shown + SHOWN_ROWS) : undefined,
  };
}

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
  span,
  thinking,
  runtimeMs,
}: ActivityGroupProps) {
  const { host } = view().state;
  const row = activityRow(group, { span, runtimeMs, preferences: host });
  const elapsed = thinking && span ? Date.now() - span.start : 0;

  return {
    row,
    title: [row.title, group.childAgent].filter(Boolean).join(" · "),
    time: formatActivityTime(timestamp, host),
    elapsed: elapsed >= 1000 ? formatDuration(elapsed) : undefined,
  };
}

/** A short single line from text of any length. */
export const oneLine = (text: string) =>
  // Cut first so a long reply costs nothing extra.
  text
    .slice(0, SUBTITLE_CHARS * 2)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUBTITLE_CHARS);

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
    row.plan?.steps.find((step) => step.status === "in_progress")?.content ??
    row.stats[0] ??
    (row.startedResponse ? "Started a response…" : undefined);

  return text && oneLine(text);
}

type ActivityGroupRowProps = ActivityGroupProps & { onPress: () => unknown };

/** One Activity row: what happened, its first line and its time. */
export function ActivityGroupRow({ onPress, ...props }: ActivityGroupRowProps) {
  const { group } = props;
  const { row, title, time, elapsed } = groupHeading(props);
  const subtitle = firstLine(row);
  const child = group.childLifecycle !== undefined;

  return (
    <NavRow
      id={`activity-${group.id}`}
      label={title}
      icon={child ? "agent" : STATE_ICONS[group.state]}
      {...(subtitle ? { subtitle } : {})}
      detail={[group.state === "failed" && "Failed", elapsed, time]
        .filter(Boolean)
        .join(" · ")}
      onPress={onPress}
    />
  );
}
