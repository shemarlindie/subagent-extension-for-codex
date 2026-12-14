import type { RenderChildren } from "claude-code";

import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { contentColumns, isTerminal, view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { inspect } from "../inspector/preview.ts";
import { Outcome, ReplyHeading } from "./outcome.tsx";

type CommandTextProps = { text: string; size?: "body" | "footnote" };

/** Text with its leading slash command, if any, standing out. */
export function CommandText({ text, size = "body" }: CommandTextProps) {
  const command = slashCommand(text);
  if (!command) return <Text size={size}>{text}</Text>;

  return (
    <Text size={size}>
      <Text color="suggestion">/{command}</Text>
      {text.slice(command.length + 1)}
    </Text>
  );
}

type WrapUpProps = {
  task: Task;
  message: ConversationMessage;
  answerable: boolean;
};

/** The worker's summary of its turn, with buttons that answer its question. */
export function WrapUp({ task, message, answerable }: WrapUpProps) {
  const { controller } = view();
  const wrapUp = message.wrap_up;
  if (!wrapUp) return null;

  const reply = async (label: string) => {
    const failure = await controller.taskActions.sendMessage(
      task,
      label,
      "steer",
    );

    if (failure) controller.reportActionFailure(failure);
  };

  return (
    <Card>
      <Text>{wrapUp.recap}</Text>
      {wrapUp.ask && <Text weight="semibold">{wrapUp.ask}</Text>}
      {answerable && wrapUp.actions?.length ? (
        <Box columnGap="xs" rowGap="xs" flexWrap="wrap" paddingTop="xs">
          {wrapUp.actions.map(({ label }, index) => (
            <Action
              id={`wrap-up-${message.id}-${index}`}
              label={label}
              primary={index === 0}
              onPress={() => reply(label)}
            />
          ))}
        </Box>
      ) : null}
    </Card>
  );
}

/** About 560 px in the desktop pane, matching the Codex panel. */
const MAX_BUBBLE_COLUMNS = 66;

type SentBubbleProps = {
  parent: boolean;
  children: RenderChildren;
};

/** Leave room on the left and let short messages fit their contents. */
export function SentBubble({ parent, children }: SentBubbleProps) {
  return (
    <Box flexDirection="column" gap="xs">
      {parent && (
        <Box justifyContent="flex-end">
          <Help>Parent agent</Help>
        </Box>
      )}
      <Box
        alignSelf="flex-end"
        justifyContent="flex-end"
        width={Math.min(
          MAX_BUBBLE_COLUMNS,
          Math.floor(contentColumns() * 0.85),
        )}
      >
        <Card appearance={parent ? "outline" : "filled"}>{children}</Card>
      </Box>
    </Box>
  );
}

/** A message someone sent the worker, set apart from its replies. */
function SentMessage({ message }: { message: ConversationMessage }) {
  const { state, host } = view();
  const parent = message.from === "parent";
  const copyKey = `copy-sent-${message.id}`;

  return (
    <Box key={message.id} flexDirection="column">
      <SentBubble parent={parent}>
        {parent && !slashCommand(message.text) ? (
          <WorkerMarkdown text={message.text} />
        ) : (
          <CommandText
            text={message.text}
            size={parent ? "body" : "footnote"}
          />
        )}
      </SentBubble>

      <Box columnGap={0.7} alignItems="center" justifyContent="flex-end">
        <IconAction
          id={copyKey}
          icon="copy"
          iconSize={10}
          inline
          label="Copy"
          onPress={(surface) => host.copy(message.text, surface)}
        />
        <Icon name="separator" dim />
        <Text size="caption" dimColor>
          {formatOutcomeTimestamp(message.timestamp, state.host)}
        </Text>
      </Box>
    </Box>
  );
}

type MessageProps = {
  task: Task;
  message: ConversationMessage;
  /** Still being written. */
  streaming: boolean;
  outcome?: TurnOutcome;
  /** The wrap-up's question is still the user's to answer. */
  answerable: boolean;
};

/** One message, with its attachments and how its turn ended. */
export function Message({
  task,
  message,
  streaming,
  outcome,
  answerable,
}: MessageProps) {
  const fromWorker = message.from === "worker";

  return (
    <Box
      flexDirection="column"
      gap="xs"
      paddingX={fromWorker && isTerminal() ? "md" : 0}
      {...(fromWorker && outcome ? { key: outcome.id } : {})}
    >
      {fromWorker && !streaming && (
        <ReplyHeading task={task} message={message} />
      )}
      {fromWorker ? (
        <WorkerMarkdown
          text={message.text}
          dim={message.kind === "message" && !streaming && !isTerminal()}
          folder={task.workspace ?? task.repository}
        />
      ) : (
        <SentMessage message={message} />
      )}
      {fromWorker &&
        !streaming &&
        citationParts(message.text).map((part, index) =>
          typeof part === "string" ? null : (
            <NavRow
              id={`reference-${message.id}-${index}`}
              icon="code"
              label={part.path}
              onPress={() =>
                inspect({ kind: "reference", path: part.path, message })
              }
            />
          ),
        )}
      <WrapUp task={task} message={message} answerable={answerable} />
      {message.attachments?.length ? (
        <MessageAttachments
          taskId={task.id}
          attachments={message.attachments}
        />
      ) : null}
      {outcome && <Outcome outcome={outcome} />}
    </Box>
  );
}
