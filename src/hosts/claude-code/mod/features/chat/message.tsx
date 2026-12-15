import type { RenderChildren } from "claude-code";

import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { contentColumns, isTerminal, view } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { inspect } from "../inspector/preview.ts";
import { canAnswer, currentTarget, messageTime } from "./chat-timeline.ts";
import { openComposer } from "./composer.tsx";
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
    const now = currentTarget(task);
    if (!now || !canAnswer(now)) return;

    if (controller.session.get("task", task.id).composerDraft) {
      view().host.notify("Draft kept. The suggested answer wasn’t added.");
    } else {
      controller.session.update("task", task.id, { composerDraft: label });
    }

    openComposer(now);
  };

  return (
    <Card>
      <Text>{wrapUp.recap}</Text>
      {wrapUp.ask && <Text weight="semibold">{wrapUp.ask}</Text>}
      {answerable && wrapUp.actions?.length ? (
        <Box gap="xs" flexWrap="wrap" paddingTop="xs">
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
  const { host } = view();
  const parent = message.from === "parent";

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

      <Box columnGap="xs" alignItems="center" justifyContent="flex-end">
        <Help>{messageTime(message.timestamp)}</Help>
        <IconAction
          id={`copy-sent-${message.id}`}
          icon="copy"
          label="Copy"
          quiet
          onPress={(surface) => host.copy(message.text, surface)}
        />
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
  // A page of twelve replies must leave room for controls and attachments.
  const long = message.text.length > 5000;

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
      {long && (
        <NavRow
          id={`full-${message.id}`}
          label="Read full message"
          subtitle={message.text.slice(0, 150)}
          onPress={() => inspect({ kind: "text", message })}
        />
      )}
      {!long &&
        (fromWorker ? (
          <WorkerMarkdown
            text={message.text}
            folder={task.workspace ?? task.repository}
          />
        ) : (
          <SentMessage message={message} />
        ))}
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
