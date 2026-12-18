import type { RenderChildren } from "claude-code";

import type { TurnOutcome } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { ConversationMessage } from "../../../../../core/shared/tasks/conversation/messages.ts";
import { citationParts } from "../../../../../panel/features/file-preview/markdown/codex-citations.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Card } from "../../ui/card.tsx";
import { CopyButton } from "../../ui/copy-button.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { contentColumns, isTerminal } from "../../ui/view.ts";
import { MessageAttachments } from "../attachments/message-attachments.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { inspect } from "../inspector/preview.ts";
import { messageTime } from "./chat-timeline.ts";
import { Outcome, ReplyHeading } from "./outcome.tsx";

type CommandTextProps = { text: string; size?: "body" | "footnote" };

/** Text with its leading slash command, if any, standing out. */
function CommandText({ text, size = "body" }: CommandTextProps) {
  const command = slashCommand(text);
  if (!command) return <Text size={size}>{text}</Text>;

  return (
    <Text size={size}>
      <Text color="suggestion">/{command}</Text>
      {text.slice(command.length + 1)}
    </Text>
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
  const parent = message.from === "parent";
  const copyId = `copy-sent-${message.id}`;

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
        <CopyButton id={copyId} text={message.text} />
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
};

/** One message, with its attachments and how its turn ended. */
export function Message({ task, message, streaming, outcome }: MessageProps) {
  const fromWorker = message.from === "worker";
  const wrapUp = message.wrap_up;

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
      {wrapUp && (
        <Card>
          <Text>{wrapUp.recap}</Text>
          {wrapUp.ask && <Text weight="semibold">{wrapUp.ask}</Text>}
        </Card>
      )}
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
