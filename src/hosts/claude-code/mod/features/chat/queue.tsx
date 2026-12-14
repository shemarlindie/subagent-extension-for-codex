import type { RenderChildren } from "claude-code";

import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { QueuedMessage } from "../../../../../core/shared/tasks/model.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { showPage } from "../inspector/navigation.ts";

/** More than one line of a message shows in any pane. */
const TEXT_CHARS = 200;

/** Runs a queue change and keeps its failure beside the queue. */
async function change(taskId: string, action: Promise<string | undefined>) {
  const { local } = view();
  const failure = await action;
  local.set(`queue:${taskId}:error`, failure);

  return !failure;
}

type QueuedRowProps = {
  task: Task;
  message: QueuedMessage;
  index: number;
  first: number;
  steerable: boolean;
};

/** A message waiting for its turn, which can be steered, edited, moved or removed. */
function QueuedRow({ task, message, index, first, steerable }: QueuedRowProps) {
  const { controller, local, state } = view();
  const { taskActions } = controller;
  const editKey = `queue:${task.id}:${message.id}:edit`;
  const draft = local.get<string>(editKey);
  const { recorded } = message;
  const disabled = state.busy;

  const save = async () => {
    if (controller.getSnapshot().busy) return;
    const text = local.get(editKey, "").trim();
    if (!text) return;

    const saved = await change(
      task.id,
      taskActions.editQueued(task, message.id, text),
    );

    if (saved) local.set(editKey, undefined);
  };

  if (draft !== undefined) {
    return (
      <Box flexDirection="column" gap="xs">
        <Field
          id={editKey}
          value={draft}
          rows={2}
          autoFocus
          onInput={(value) => local.set(editKey, value)}
          onSubmit={save}
        />
        <Actions>
          <Action
            id={`${editKey}-cancel`}
            label="Cancel"
            quiet
            onPress={() => local.set(editKey, undefined)}
          />
          <Action
            id={`${editKey}-save`}
            label="Save"
            primary
            disabled={disabled}
            onPress={save}
          />
        </Actions>
      </Box>
    );
  }

  const text = [
    message.from === "parent" ? "Parent agent · " : "",
    slashCommand(message.message) && recorded && index === 0
      ? "Runs next · "
      : "",
    message.message,
    message.attachment_titles?.length
      ? ` · ${message.attachment_titles.join(", ")}`
      : "",
  ].join("");

  const move = (to: number) => () =>
    change(task.id, taskActions.moveQueued(task, message.id, to));

  const key = `queued-${message.id}`;

  return (
    <Box flexDirection="column" gap="xs">
      <Text>
        {index + 1}. {clip(text, TEXT_CHARS)}
      </Text>
      <Actions>
        {!recorded && steerable && (
          <Action
            id={`${key}-steer`}
            label="Steer"
            disabled={disabled}
            onPress={() =>
              change(task.id, taskActions.steerQueued(task, message.id))
            }
          />
        )}
        {!recorded && (
          <Action
            id={`${key}-edit`}
            label="Edit"
            disabled={disabled}
            onPress={() => local.set(editKey, message.message)}
          />
        )}
        {!recorded && index > first && (
          <Action
            id={`${key}-up`}
            label="Move up"
            quiet
            disabled={disabled}
            onPress={move(index - 1)}
          />
        )}
        {!recorded && index < task.queue.length - 1 && (
          <Action
            id={`${key}-down`}
            label="Move down"
            quiet
            disabled={disabled}
            onPress={move(index + 1)}
          />
        )}
        <Action
          id={`${key}-remove`}
          label="Remove"
          quiet
          disabled={disabled}
          onPress={() =>
            change(task.id, taskActions.removeQueued(task, message.id))
          }
        />
      </Actions>
    </Box>
  );
}

type UncertainRowProps = {
  task: Task;
  message: QueuedMessage;
  resolvable: boolean;
};

/** A steer whose delivery the service couldn't confirm. */
function UncertainRow({ task, message, resolvable }: UncertainRowProps) {
  const { controller, state } = view();

  const resolve = (resend: boolean) => () =>
    change(
      task.id,
      controller.taskActions.resolveDelivery(task, message.id, resend),
    );

  return (
    <Box flexDirection="column">
      <Text>{clip(message.message, TEXT_CHARS)}</Text>
      <Text color="warning" size="footnote">
        Delivery unconfirmed. Check the conversation before sending again.
      </Text>
      {resolvable && (
        <Actions>
          <Action
            id={`keep-${message.id}`}
            label="Don’t resend"
            disabled={state.busy}
            onPress={resolve(false)}
          />
          <Action
            id={`resend-${message.id}`}
            label="Send again"
            disabled={state.busy}
            onPress={resolve(true)}
          />
        </Actions>
      )}
    </Box>
  );
}

type QueueHeadingProps = { title: string; children?: RenderChildren };

/** What the messages below it wait for, and what can be done with all of them. */
const QueueHeading = ({ title, children }: QueueHeadingProps) => (
  <Box columnGap="xs" alignItems="center" flexWrap="wrap">
    <Box flexGrow={1}>
      <Text weight="semibold" size="footnote">
        {title}
      </Text>
    </Box>
    {children}
  </Box>
);

/** Messages not sent yet: steers the running turn takes next, then the queue. */
export function MessageQueue({ task }: { task: Task }) {
  const { controller, local, state } = view();
  const { pending_steers: steers, queue, queue_paused: paused } = task;
  const retry = task.retry_pending;

  if (!steers.length && !queue.length && !retry) {
    return <Help>No queued messages.</Help>;
  }

  const { taskActions } = controller;
  // Steers the worker already has lead the queue and stay there.
  const first = queue.filter((queued) => queued.recorded).length;
  const uncertain = queue.find(({ submission }) => submission === "uncertain");

  const steerable =
    composerMode(task) === "busy" && !uncertain && !steers.length;

  const errorKey = `queue:${task.id}:error`;
  const error = local.get<string>(errorKey);
  const resume = () => change(task.id, taskActions.resumeQueue(task));

  return (
    <Card appearance="outline">
      {retry && !uncertain && (
        <QueueHeading title="The last turn didn’t start">
          <Action
            id="queue-retry"
            label="Retry turn"
            disabled={state.busy}
            onPress={resume}
          />
        </QueueHeading>
      )}
      {steers.length > 0 && (
        <QueueHeading title="Steering">
          <Action
            id="queue-interrupt"
            label="Interrupt and send now"
            quiet
            disabled={state.busy}
            onPress={() =>
              change(task.id, taskActions.interruptTask(task, true))
            }
          />
        </QueueHeading>
      )}
      {steers.map(({ message }) => (
        <Text wrap="truncate-end">{clip(message, TEXT_CHARS)}</Text>
      ))}
      {queue.length > 0 && (
        <QueueHeading
          title={`${paused ? "Queue paused" : "Queued"} · ${queue.length}`}
        >
          {paused && !uncertain && !retry && (
            <Box columnGap="xs">
              <Action
                id="queue-clear"
                label="Clear"
                quiet
                disabled={state.busy}
                onPress={() => change(task.id, taskActions.clearQueue(task))}
              />
              <Action
                id="queue-resume"
                label="Resume"
                disabled={state.busy}
                onPress={resume}
              />
            </Box>
          )}
        </QueueHeading>
      )}
      {queue.map((message, index) =>
        message.submission === "uncertain" ? (
          <UncertainRow
            task={task}
            message={message}
            resolvable={message.id === uncertain?.id}
          />
        ) : (
          <QueuedRow
            task={task}
            message={message}
            index={index}
            first={first}
            steerable={steerable}
          />
        ),
      )}
      {error && <Failure>{error}</Failure>}
    </Card>
  );
}

/** Surface delivery problems ahead of the ordinary queue count. */
export function QueueButton({ task }: { task: Task }) {
  const { queue, pending_steers: steers } = task;

  const label = () => {
    if (queue.some((message) => message.submission === "uncertain")) {
      return "Delivery unconfirmed";
    }

    if (task.retry_pending) return "Retry turn…";
    if (steers.length) return "Steering";

    if (queue.length) {
      return task.queue_paused ? "Queue paused" : `${queue.length} queued`;
    }

    return undefined;
  };

  const text = label();

  return text ? (
    <Action
      id="show-queue"
      label={text}
      quiet={!task.queue_paused}
      onPress={() => showPage("queue")}
    />
  ) : null;
}
