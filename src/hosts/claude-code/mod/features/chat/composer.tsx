import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";
import type { Delivery } from "../../../../../core/shared/tasks/model.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  composerMode,
  type ComposerMode,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import {
  commandQuery,
  matchingCommands,
} from "../../../../../panel/features/tasks/chat/composer/command-match.ts";
import {
  sendDraft,
  stopTurn,
} from "../../../../../panel/features/tasks/chat/composer/send-draft.ts";
import {
  formatDuration,
  runtimeLive,
  taskRuntimeMs,
} from "../../../../../panel/features/tasks/list/duration.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { isTerminal, liveTime, view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { showPage } from "../inspector/navigation.ts";
import { QueueButton } from "./queue.tsx";

/** How tall the message field is. Longer text scrolls inside it. */
const FIELD_ROWS = 2;

/** The request the user opened the composer for, by task. */
const openedKey = (taskId: string) => `composer-opened:${taskId}`;

/** Focus only when the user asks to write, never on an ordinary visit. */
export function openComposer(task: Task) {
  const { local } = view();
  local.hold("preview:focus-composer", true);
  if (task.pending_input) local.hold(openedKey(task.id), task.pending_input.id);
  showPage("desk");
}

/** Whether a request hides the composer, so the answer comes first. */
const isCollapsed = (task: Task) =>
  task.pending_input !== undefined &&
  view().local.get(openedKey(task.id), "") !== task.pending_input.id;

// A terminal button with an icon fills the row and hides Stop.
const queueIcon = () => (isTerminal() ? undefined : "up");

/** How many matching commands show at once. */
const SHOWN_COMMANDS = 2;

const SUBMIT_LABELS: Record<ComposerMode, string> = {
  idle: "Send",
  busy: "Steer",
  input: "Queue",
};

const COMMAND_FIELD = "preview:command-field";

/** Suggest commands only while the entire draft is a command name. */
const query = (text: string) => commandQuery(text, text.length);

/** The worker's slash commands that match the one being typed. */
function commandSuggestions(task: Task, composerDraft: string) {
  const { controller, local } = view();
  const prefix = query(composerDraft);
  if (prefix === undefined) return null;

  const { value } = local.load(
    `commands:${task.id}:${task.folder_trust_pending ?? ""}`,
    () =>
      controller.tool<{ commands: ProviderCommand[] }>("app_list_commands", {
        task_id: task.id,
      }),
  );

  if (!value) return null;
  const matches = matchingCommands(value.commands, prefix);

  if (!matches.length) return null;

  return (
    <Box columnGap="xs" alignItems="center">
      {matches
        .slice(0, SHOWN_COMMANDS)
        .map(({ name, argument_hint, description }) => (
          <Box flexShrink={1}>
            <RowButton
              id={`command-${name}`}
              label={`/${name}`}
              onPress={() => {
                controller.session.update("task", task.id, {
                  composerDraft: `/${name} `,
                });

                // Desktop restores the caret by key. Start at the end of the completed command.
                local.hold("preview:focus-composer", true);
                local.toggle(COMMAND_FIELD);
              }}
            >
              <Text wrap="truncate-end">
                {`/${name}`}
                {matches.length === 1 && (
                  <Help>{`  ${argument_hint || description || ""}`}</Help>
                )}
              </Text>
            </RowButton>
          </Box>
        ))}
      {matches.length > SHOWN_COMMANDS && (
        <Help>{matches.length - SHOWN_COMMANDS} more</Help>
      )}
    </Box>
  );
}

/** A missing checkout blocks sending. A running worker can still be stopped. */
function composerState(task: Task) {
  const { state, controller } = view();
  const session = controller.session.get("task", task.id);

  const { composerSending, composerStopping, composerDraft, composerError } =
    session;

  const chat = state.chat?.task === task.id ? state.chat : undefined;
  const missing = chat?.missing;

  const disabled =
    !chat || state.busy || !state.connected || Boolean(composerStopping);

  const blocked = disabled || composerSending || missing;
  let status;
  if (composerSending) status = "Sending…";
  if (composerStopping) status = "Stopping the current turn…";

  return { composerDraft, composerError, disabled, missing, blocked, status };
}

/**
 * Enter sends, or steers while a turn runs. While the worker waits for input,
 * messages can only be queued.
 */
export function Composer({ task }: { task: Task }) {
  const { controller, local, state, host } = view();

  const { composerDraft, composerError, disabled, missing, blocked, status } =
    composerState(task);

  const mode = composerMode(task);
  const hasMessage = hasText(composerDraft);

  const send = async (delivery: Delivery) => {
    if (blocked) return;

    const sending = sendDraft(controller, task, delivery);

    host.redraw();
    await sending;
    host.redraw();
  };

  const stop = async () => {
    const stopping = stopTurn(controller, task);
    host.redraw();
    await stopping;
    host.redraw();
  };

  // A reply already sent makes the next message a follow-up.
  const replied = task.reply?.turn === task.turn;
  const submitLabel = mode === "busy" && replied ? "Send" : SUBMIT_LABELS[mode];
  const submit = () => send(mode === "input" ? "queue" : "steer");

  const collapsed = isCollapsed(task);

  const stopButton = mode !== "idle" && (
    <Action
      id="composer-stop"
      label="Stop"
      quiet={!collapsed}
      disabled={disabled}
      onPress={stop}
    />
  );

  if (collapsed) {
    return (
      <Box flexDirection="column" gap="xs">
        <Box columnGap="xs" alignItems="center" justifyContent="space-between">
          <Action
            id="composer-show"
            label={status ?? `Queue a message${hasMessage ? " (draft)" : "…"}`}
            quiet
            icon={queueIcon()}
            iconSize={9}
            onPress={() => openComposer(task)}
          />
          {stopButton}
        </Box>
        <QueueButton task={task} />
      </Box>
    );
  }

  const worker = providerName(task.provider, state.workers);

  // While composing, keep the live clock in Details so it cannot interrupt typing.
  const workerLabel = () => {
    if (mode === "idle" || composerDraft) return worker;
    const now = runtimeLive(task) ? liveTime("second") : Date.now();

    return `${worker} · ${formatDuration(taskRuntimeMs(task, now))}`;
  };

  const autoFocus = local.get<true>("preview:focus-composer");
  if (autoFocus) local.hold("preview:focus-composer", undefined);

  const input = (
    <Field
      id={`${local.get(COMMAND_FIELD) ? "command" : "composer"}:${task.id}`}
      placeholder={
        {
          input: "Queue a message…",
          idle: "Send a follow-up…",
          busy: `Message ${worker}…`,
        }[mode]
      }
      value={composerDraft}
      rows={FIELD_ROWS}
      autoFocus={autoFocus}
      onInput={(value) =>
        controller.session.update("task", task.id, { composerDraft: value })
      }
      redrawOn={(text) => (text ? (query(text) ?? hasText(text)) : undefined)}
      onSubmit={submit}
    />
  );

  return (
    <Box flexDirection="column" gap="xs">
      {commandSuggestions(task, composerDraft) ?? (
        <Box alignItems="center" justifyContent="space-between" flexWrap="wrap">
          <Action
            id="run-settings"
            label={workerLabel()}
            quiet
            onPress={() => showPage("worker")}
          />
          <QueueButton task={task} />
        </Box>
      )}
      <DraftFiles scope="task" id={task.id} />
      {isTerminal() ? <Card appearance="filled">{input}</Card> : input}
      <Box columnGap="xs" alignItems="center">
        <AttachButton scope="task" id={task.id} />
        <Box flexGrow={1} flexShrink={1}>
          {status && <Help>{status}</Help>}
        </Box>
        {stopButton}
        {mode === "busy" && (
          <Action
            id="composer-queue"
            label="Queue"
            disabled={blocked || !hasMessage}
            onPress={() => send("queue")}
          />
        )}
        <Action
          id="composer-send"
          label={submitLabel}
          primary
          disabled={blocked || !hasMessage}
          onPress={submit}
        />
      </Box>
      {missing && <Help>Restore the missing checkout to send messages.</Help>}
      {composerError && <Failure>{composerError}</Failure>}
    </Box>
  );
}
