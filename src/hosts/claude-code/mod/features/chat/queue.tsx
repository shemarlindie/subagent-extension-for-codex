import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import type { QueuedMessage } from "../../../../../core/shared/tasks/model.ts";
import { composerMode } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { MenuButton, MenuItems } from "../../ui/menu.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";

/** The columns a queued row's menu and gap take. */
const ROW_CHROME = 5;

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
  steerable: boolean;
};

/** A message waiting for its turn, which can be steered, edited, moved or removed. */
function QueuedRow({ task, message, index, steerable }: QueuedRowProps) {
  const { controller, local, state, event } = view();
  const { taskActions } = controller;
  const editKey = `queue:${task.id}:${message.id}:edit`;
  const draft = local.get<string | undefined>(editKey, undefined);
  // Steers the worker already has lead the queue and stay there.
  const first = task.queue.filter((queued) => queued.recorded).length;
  const { recorded } = message;
  const disabled = state.busy;

  const save = async () => {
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
      <Box flexDirection="column">
        <Field
          id={editKey}
          value={draft}
          rows={2}
          submitLabel="save"
          autoFocus
          onInput={(value) => local.hold(editKey, value)}
          onSubmit={save}
        />
        <Box columnGap={1}>
          <Action
            id={`${editKey}-save`}
            label="Save"
            primary
            disabled={disabled}
            onPress={save}
          />
          <Action
            id={`${editKey}-cancel`}
            label="Cancel"
            onPress={() => local.set(editKey, undefined)}
          />
        </Box>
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

  const menu = `queued-${message.id}`;

  return (
    <Box flexDirection="column">
      <Box columnGap={1}>
        <Box flexGrow={1}>
          <Text>{clip(text, event.props.bodyColumns - ROW_CHROME)}</Text>
        </Box>
        <MenuButton id={menu} />
      </Box>
      <MenuItems
        id={menu}
        items={[
          ...(!recorded && steerable
            ? [
                {
                  id: "steer",
                  label: "Steer",
                  disabled,
                  onPress: () =>
                    change(task.id, taskActions.steerQueued(task, message.id)),
                },
              ]
            : []),
          ...(recorded
            ? []
            : [
                {
                  id: "edit",
                  label: "Edit",
                  disabled,
                  onPress: () => local.set(editKey, message.message),
                },
              ]),
          ...(!recorded && index > first
            ? [
                {
                  id: "up",
                  label: "Move up",
                  disabled,
                  onPress: move(index - 1),
                },
              ]
            : []),
          ...(!recorded && index < task.queue.length - 1
            ? [
                {
                  id: "down",
                  label: "Move down",
                  disabled,
                  onPress: move(index + 1),
                },
              ]
            : []),
          {
            id: "remove",
            label: "Remove",
            disabled,
            onPress: () =>
              change(task.id, taskActions.removeQueued(task, message.id)),
          },
        ]}
      />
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
      <Text wrap="truncate-end">{message.message}</Text>
      <Text color="warning">The worker may already have this message</Text>
      {resolvable && (
        <Box columnGap={1}>
          <Action
            id={`resend-${message.id}`}
            label="Send again"
            disabled={state.busy}
            onPress={resolve(true)}
          />
          <Action
            id={`keep-${message.id}`}
            label="Don’t resend"
            disabled={state.busy}
            onPress={resolve(false)}
          />
        </Box>
      )}
    </Box>
  );
}

/** Messages not sent yet: steers the running turn takes next, then the queue. */
export function MessageQueue({ task }: { task: Task }) {
  const { controller, local, state } = view();
  const { pending_steers: steers, queue, queue_paused: paused } = task;
  const retry = task.retry_pending;
  if (!steers.length && !queue.length && !retry) return null;
  const { taskActions } = controller;
  const uncertain = queue.find(({ submission }) => submission === "uncertain");
  const steerable = composerMode(task) === "busy" && !uncertain;
  const errorKey = `queue:${task.id}:error`;
  const error = local.get<string | undefined>(errorKey, undefined);
  const resume = () => change(task.id, taskActions.resumeQueue(task));

  return (
    <Box flexDirection="column">
      {retry && !uncertain && (
        <Action
          id="queue-retry"
          label="Retry turn"
          disabled={state.busy}
          onPress={resume}
        />
      )}
      {steers.length > 0 && (
        <Box columnGap={2}>
          <Text bold>Steer</Text>
          <Action
            id="queue-interrupt"
            label="Interrupt and send now"
            quiet
            disabled={state.busy}
            onPress={() =>
              change(task.id, taskActions.interruptTask(task, true))
            }
          />
        </Box>
      )}
      {steers.map(({ message }) => (
        <Text wrap="truncate-end">{message}</Text>
      ))}
      {queue.length > 0 && (
        <Box columnGap={2}>
          <Text bold>
            {paused ? "Queue paused" : "Queued"} · {queue.length}
          </Text>
          {paused && !uncertain && !retry && (
            <Action
              id="queue-resume"
              label="Resume"
              quiet
              disabled={state.busy}
              onPress={resume}
            />
          )}
          {paused && !uncertain && !retry && (
            <Action
              id="queue-clear"
              label="Clear"
              quiet
              disabled={state.busy}
              onPress={() => change(task.id, taskActions.clearQueue(task))}
            />
          )}
        </Box>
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
            steerable={steerable}
          />
        ),
      )}
      {error && <Text color="error">{error}</Text>}
    </Box>
  );
}
