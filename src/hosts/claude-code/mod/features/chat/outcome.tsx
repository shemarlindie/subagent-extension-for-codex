import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { formatCost } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";

const OUTCOMES: Record<TurnOutcome["outcome"], string> = {
  completed: "Responded",
  failed: "Failed",
  interrupted: "Interrupted",
};

type OutcomeProps = {
  task: Task;
  outcome: TurnOutcome;
  /** The worker's message this turn ended with. */
  response?: ConversationMessage;
};

/** Where a turn ended: when, how long it ran, what it cost and what to do next. */
export function Outcome({ task, outcome, response }: OutcomeProps) {
  const { controller, state, host } = view();

  const facts = [
    formatOutcomeTimestamp(outcome.timestamp, state.host),
    formatDuration(outcome.runtime_ms),
    ...(typeof outcome.cost_usd === "number"
      ? [`~${formatCost(outcome.cost_usd)}`]
      : []),
  ];

  return (
    <Box flexDirection="column">
      {outcome.outcome !== "completed" && (
        <Text color={outcome.outcome === "failed" ? "error" : "warning"}>
          {OUTCOMES[outcome.outcome]}
        </Text>
      )}
      <Box columnGap={2} flexWrap="wrap">
        <Text dimColor>{facts.join(" · ")}</Text>
        {response && (
          <Action
            id={`copy-${outcome.id}`}
            label="Copy"
            quiet
            onPress={(surface) => host.copy(response.text, surface)}
          />
        )}
        {response && (
          <Action
            id={`unread-${outcome.id}`}
            label="Mark unread"
            quiet
            onPress={() =>
              controller.taskActions.unread.markUnreadFrom(
                task,
                response.event_id,
              )
            }
          />
        )}
        <Action
          id={`activity-${outcome.id}`}
          label="View activity"
          quiet
          onPress={() => controller.taskDetails.viewTurn(outcome.turn)}
        />
        {response?.kind === "reply" && (
          <AskAboutReply task={task} message={response} />
        )}
      </Box>
      {outcome.error && <Text color="error">{outcome.error}</Text>}
    </Box>
  );
}

type AskAboutReplyProps = { task: Task; message: ConversationMessage };

/** Prepares a message to this session about a reply. */
export function AskAboutReply({ task, message }: AskAboutReplyProps) {
  const { controller, state } = view();
  if (!state.conversation) return null;

  return (
    <Action
      id={`ask-${message.id}`}
      label="Ask Claude Code"
      quiet
      onPress={() =>
        controller.prepareHandoff(
          task,
          { kind: "reply", id: message.id },
          message.text,
        )
      }
    />
  );
}
