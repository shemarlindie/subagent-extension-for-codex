import type { MessageAttachment } from "../../../../core/shared/attachments/model.ts";
import { conversation } from "../../../../core/shared/tasks/conversation/messages.ts";
import type { Task } from "../../../app/state/types.ts";
import type { UserDateTimePreferences } from "../../../shared/utils/user-date-time.ts";
import { ChatMessageView } from "../chat/timeline/chat-message-view.tsx";
import { ActivityAttachments } from "./activity-attachments.tsx";
import { ActivityTime } from "./activity-time.tsx";
import { TimelineDot, TimelineItem } from "./timeline.tsx";

type TaskRequestActivityProps = {
  task: Task;
  attachments?: MessageAttachment[];
  last: boolean;
  preferences?: UserDateTimePreferences;
};

/** The initial request is task data, not a provider event with a raw response. */
export function TaskRequestActivity({
  task,
  attachments,
  last,
  preferences,
}: TaskRequestActivityProps) {
  const message = conversation(task, [])[0];

  return (
    <TimelineItem
      render={<article />}
      first
      last={last}
      className="activity-group activity-request"
      data-activity-id={`activity-${task.id}-request`}
    >
      <div className="activity-group-heading">
        <TimelineDot />
        <span className="activity-group-title">
          <strong>Initial request</strong>
        </span>
        <ActivityTime timestamp={task.created_at} preferences={preferences} />
      </div>
      <ChatMessageView message={message} worker="" />
      {attachments && (
        <ActivityAttachments taskId={task.id} attachments={attachments} />
      )}
    </TimelineItem>
  );
}
