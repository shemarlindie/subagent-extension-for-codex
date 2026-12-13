import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { formatCost } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import { formatDuration } from "../../../../../panel/features/tasks/list/duration.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Menu, type MenuItem } from "../../ui/menu.tsx";
import { view } from "../../ui/view.ts";
import { MessageActions } from "./message-actions.tsx";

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

  const menu: MenuItem[] = [
    ...(response?.kind === "reply" && state.conversation
      ? [
          {
            id: "ask",
            label: "Ask Claude Code",
            onPress: () => askAboutReply(task, response),
          },
        ]
      : []),
    {
      id: "activity",
      label: "View activity",
      onPress: () => controller.taskDetails.viewTurn(outcome.turn),
    },
    ...(response
      ? [
          {
            id: "unread",
            label: "Mark unread",
            onPress: () =>
              controller.taskActions.unread.markUnreadFrom(
                task,
                response.event_id,
              ),
          },
        ]
      : []),
  ];

  const copyKey = `copy-response-${outcome.id}`;
  const menuId = `turn-${outcome.id}`;

  const actions = (
    <Box alignItems="center">
      {/* One text, so a narrow pane wraps the facts after the outcome. */}
      <Box flexGrow={1} flexShrink={1}>
        <Help>
          {outcome.outcome !== "completed" && (
            <Text
              weight="medium"
              color={outcome.outcome === "failed" ? "error" : "warning"}
            >
              {`${OUTCOMES[outcome.outcome]}  `}
            </Text>
          )}
          {facts.join(" · ")}
        </Help>
      </Box>
      {response && (
        <IconAction
          id={copyKey}
          icon="copy"
          label="Copy"
          onPress={(surface) => host.copy(response.text, surface)}
        />
      )}
      <Menu id={menuId} items={menu} />
    </Box>
  );

  return (
    <Box flexDirection="column">
      {response && outcome.outcome === "completed" ? (
        <MessageActions copyKey={copyKey} menuId={menuId}>
          {actions}
        </MessageActions>
      ) : (
        actions
      )}
      {outcome.error && <Failure>{outcome.error}</Failure>}
    </Box>
  );
}

/** Prepares a message to this session about a reply. */
const askAboutReply = (task: Task, message: ConversationMessage) =>
  view().controller.prepareHandoff(
    task,
    { kind: "reply", id: message.id },
    message.text,
  );

type AskAboutReplyProps = { task: Task; message: ConversationMessage };

/** Asks this session about a reply that doesn't end its turn. */
export function AskAboutReply({ task, message }: AskAboutReplyProps) {
  if (!view().state.conversation) return null;

  return (
    <Action
      id={`ask-${message.id}`}
      label="Ask Claude Code"
      quiet
      onPress={() => askAboutReply(task, message)}
    />
  );
}
