import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { formatOutcomeTimestamp } from "../../../../../panel/features/tasks/chat/timeline/outcome-timestamp.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { isTerminal, view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { AskAboutReply, Outcome } from "./outcome.tsx";

/** Text with its leading slash command, if any, standing out. */
export function CommandText({ text }: { text: string }) {
  const command = slashCommand(text);
  if (!command) return <Text>{text}</Text>;

  return (
    <Text>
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
function WrapUp({ task, message, answerable }: WrapUpProps) {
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

/** A message someone sent the worker, set apart from its replies. */
function SentMessage({ message }: { message: ConversationMessage }) {
  const { state, host } = view();
  const parent = message.from === "parent";
  const command = slashCommand(message.text) !== undefined;

  return (
    <Card filled>
      <Box flexDirection="column">
        <Box columnGap="xs" alignItems="center">
          <Text weight="semibold" size="footnote">
            {parent ? "Parent agent" : "You"}
          </Text>
          <Box flexGrow={1}>
            <Help>{formatOutcomeTimestamp(message.timestamp, state.host)}</Help>
          </Box>
          <IconAction
            id={`copy-${message.id}`}
            icon="copy"
            label="Copy"
            onPress={(surface) => host.copy(message.text, surface)}
          />
        </Box>
        {parent && !command ? (
          <WorkerMarkdown text={message.text} />
        ) : (
          <CommandText text={message.text} />
        )}
      </Box>
    </Card>
  );
}

type MessageProps = {
  task: Task;
  message: ConversationMessage;
  /** The worker's name, such as Claude, unless the row above already says it. */
  worker?: string;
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
  worker,
  streaming,
  outcome,
  answerable,
}: MessageProps) {
  const fromWorker = message.from === "worker";

  return (
    <Box flexDirection="column" gap="xs">
      {fromWorker ? (
        <Box
          flexDirection="column"
          gap={0.4}
          paddingX={isTerminal() ? "md" : 0}
        >
          {worker && (
            <Text weight="semibold" size="footnote">
              {worker}
            </Text>
          )}
          <WorkerMarkdown
            text={message.text}
            folder={task.workspace ?? task.repository}
          />
        </Box>
      ) : (
        <SentMessage message={message} />
      )}
      <WrapUp task={task} message={message} answerable={answerable} />
      {message.attachments?.length ? (
        <MessageAttachments
          taskId={task.id}
          attachments={message.attachments}
        />
      ) : null}
      {outcome && (
        <Outcome
          task={task}
          outcome={outcome}
          {...(fromWorker ? { response: message } : {})}
        />
      )}
      {!outcome && message.kind === "reply" && !streaming && (
        <AskAboutReply task={task} message={message} />
      )}
    </Box>
  );
}
