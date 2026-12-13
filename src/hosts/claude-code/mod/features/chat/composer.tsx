import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";
import type { Delivery } from "../../../../../core/shared/tasks/model.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  composerMode,
  spentBudget,
  type ComposerMode,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import {
  commandToken,
  matchingCommands,
} from "../../../../../panel/features/tasks/chat/composer/command-match.ts";
import {
  sendDraft,
  stopTurn,
} from "../../../../../panel/features/tasks/chat/composer/send-draft.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { isTerminal, updateSession, view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { RunSettings } from "./run-settings.tsx";

/** How tall the message field is. Longer text scrolls inside it. */
const FIELD_ROWS = 2;

/** The request the user opened the composer for, by task. */
const openedKey = (taskId: string) => `composer-opened:${taskId}`;

/** Whether a request hides the composer, so the answer comes first. */
const isCollapsed = (task: Task) =>
  task.pending_input !== undefined &&
  view().local.get(openedKey(task.id), "") !== task.pending_input.id;

/** The composer's height while it has no attachments or error. */
export const composerRows = (task: Task) => (isCollapsed(task) ? 2.8 : 6.2);

/** How many matching commands show at once. */
const SHOWN_COMMANDS = 5;

const SUBMIT_LABELS: Record<ComposerMode, string> = {
  idle: "Send",
  busy: "Steer",
  input: "Queue",
};

/** The worker's slash commands that match the one being typed. */
function Commands({ task }: { task: Task }) {
  const { controller, local } = view();
  const { composerDraft } = controller.session.get("task", task.id);
  if (!composerDraft.startsWith("/")) return null;

  const { value } = local.load(
    `commands:${task.id}:${task.folder_trust_pending ?? ""}`,
    () =>
      controller.tool<{ commands: ProviderCommand[] }>("app_list_commands", {
        task_id: task.id,
      }),
  );

  const token = commandToken(composerDraft);
  // A space after the name ends the choice.
  if (!value || !token || composerDraft !== token) return null;
  const matches = matchingCommands(value.commands, token.slice(1));

  return (
    <Card>
      {matches
        .slice(0, SHOWN_COMMANDS)
        .map(({ name, argument_hint, description }) => (
          <RowButton
            id={`command-${name}`}
            label={`/${name}`}
            onPress={() =>
              updateSession("task", task.id, { composerDraft: `/${name} ` })
            }
          >
            <Box flexDirection="column" flexShrink={1}>
              <Text>{`/${name} ${argument_hint}`.trim()}</Text>
              {description && (
                <Text dimColor size="footnote" wrap="truncate-end">
                  {description}
                </Text>
              )}
            </Box>
          </RowButton>
        ))}
      {matches.length > SHOWN_COMMANDS && (
        <Help>{matches.length - SHOWN_COMMANDS} more</Help>
      )}
    </Card>
  );
}

/**
 * Sends the user's messages. Enter sends, or steers while a turn runs. While
 * the worker waits for input, messages can only be queued.
 */
export function Composer({ task }: { task: Task }) {
  const { controller, local, reader, state, host } = view();

  const { composerDraft, composerError, composerSending, composerStopping } =
    controller.session.get("task", task.id);

  const mode = composerMode(task);
  const spent = spentBudget(task);
  const ready = state.chat?.task === task.id;
  const blocked = !ready || state.busy || Boolean(spent);
  const hasMessage = Boolean(composerDraft.trim());

  const send = async (delivery: Delivery) => {
    if (blocked) return;

    const sending = sendDraft(controller, task, delivery, () =>
      reader.showLatest(),
    );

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

  const progress = () => {
    if (composerStopping) return "Stopping the current turn…";
    if (composerSending) return "Sending…";

    return undefined;
  };

  // A reply already sent makes the next message a follow-up.
  const replied = task.reply?.turn === task.turn;
  const status = progress();
  const submitLabel = mode === "busy" && replied ? "Send" : SUBMIT_LABELS[mode];
  const submit = () => send(mode === "input" ? "queue" : "steer");

  const stopButton = mode !== "idle" && (
    <Action
      id="composer-stop"
      label="Stop"
      disabled={!ready || state.busy}
      onPress={stop}
    />
  );

  if (isCollapsed(task)) {
    return (
      <Box flexDirection="column" gap="xs">
        <Box columnGap="xs" alignItems="center" justifyContent="space-between">
          <Action
            id="composer-show"
            label={status ?? `Queue a message${hasMessage ? " (draft)" : "…"}`}
            quiet
            icon="up"
            iconSize={9}
            onPress={() =>
              local.set(openedKey(task.id), task.pending_input?.id)
            }
          />
          {stopButton}
        </Box>
        <RunSettings task={task} />
      </Box>
    );
  }

  const input = (
    <Field
      id={`composer:${task.id}`}
      placeholder={
        spent
          ? "Raise the limit to continue"
          : `Work with ${providerName(task.provider, state.workers)}`
      }
      value={composerDraft}
      rows={FIELD_ROWS}
      onInput={(value) =>
        updateSession("task", task.id, { composerDraft: value })
      }
      onSubmit={submit}
    />
  );

  return (
    <Box flexDirection="column" gap="xs">
      <Commands task={task} />
      <DraftFiles scope="task" id={task.id} />
      {isTerminal() ? <Card appearance="filled">{input}</Card> : input}
      <Box columnGap="xs" alignItems="center">
        <AttachButton scope="task" id={task.id} />
        <Box flexGrow={1}>{status && <Help>{status}</Help>}</Box>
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
      {composerError && <Failure>{composerError}</Failure>}
      <RunSettings task={task} />
    </Box>
  );
}
