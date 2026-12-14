import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { formatCost } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { taskLinks } from "../inspector/navigation.ts";
import { closePreview, inspect } from "../inspector/preview.ts";

/** Duration and cost stay with the turn even when it ended without a reply. */
export function Outcome({ outcome }: { outcome: TurnOutcome }) {
  const facts = [
    { completed: "", failed: "Failed", interrupted: "Interrupted" }[
      outcome.outcome
    ],
    formatOutcomeTimestamp(outcome.timestamp, view().state.host),
    formatDuration(outcome.runtime_ms),
    typeof outcome.cost_usd === "number"
      ? `~${formatCost(outcome.cost_usd)}`
      : "",
  ];

  return (
    <Box flexDirection="column" gap="xs">
      <Help>{facts.filter(Boolean).join(" · ")}</Help>
      {outcome.error && <Failure>{outcome.error}</Failure>}
    </Box>
  );
}

type ReplyProps = { task: Task; message: ConversationMessage };

/** Worker messages always expose their controls, including on touch surfaces. */
export function ReplyHeading({ task, message }: ReplyProps) {
  const { host, state } = view();

  return (
    <Box columnGap="xs" alignItems="center">
      <Text weight="medium">{providerName(task.provider, state.workers)}</Text>
      <Box flexGrow={1} flexShrink={1}>
        {message.timestamp && (
          <Help>{formatOutcomeTimestamp(message.timestamp, state.host)}</Help>
        )}
      </Box>
      <IconAction
        id={`copy-response-${message.id}`}
        icon="copy"
        label="Copy"
        quiet
        onPress={(surface) => host.copy(message.text, surface)}
      />
      <IconAction
        icon="more"
        id={`turn-${message.id}`}
        quiet
        label="More"
        onPress={() => inspect({ kind: "reply", message })}
      />
    </Box>
  );
}

/** Actions that apply to one recorded reply. */
export function ReplyActions({ task, message }: ReplyProps) {
  const { controller, state, host } = view();

  return (
    <Page
      title="Reply actions"
      subtitle={`${task.title} · Turn ${message.turn}`}
      backLabel="Conversation"
      onBack={closePreview}
    >
      <Box flexDirection="column">
        <NavRow
          immediate
          id="reply-copy"
          label="Copy"
          icon="copy"
          onPress={(surface) => host.copy(message.text, surface)}
        />
        {message.turn === task.turn && (
          <NavRow id="reply-changes" {...taskLinks.changes} />
        )}
        <NavRow
          id="reply-activity"
          icon="current"
          label="View activity"
          onPress={() => {
            view().local.forget("preview:inspect");

            return controller.taskDetails.viewTurn(message.turn);
          }}
        />
        {state.conversation && message.kind === "reply" && (
          <NavRow
            id="ask-reply"
            icon="send"
            label="Ask Claude Code"
            onPress={() =>
              controller.prepareHandoff(
                task,
                { kind: "reply", id: message.id },
                message.text,
              )
            }
          />
        )}
        <NavRow
          id="reply-unread"
          icon="unread"
          immediate
          label="Mark unread from here"
          onPress={() =>
            controller.taskActions.unread.markUnreadFrom(task, message.event_id)
          }
        />
        <NavRow
          id="reply-all"
          {...taskLinks.conversation}
          onPress={closePreview}
        />
      </Box>
    </Page>
  );
}
