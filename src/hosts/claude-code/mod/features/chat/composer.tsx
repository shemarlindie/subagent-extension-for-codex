import type { Delivery } from "../../../../../core/shared/tasks/model.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  composerMode,
  spentBudget,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import {
  sendDraft,
  stopTurn,
} from "../../../../../panel/features/tasks/chat/composer/send-draft.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { isTerminal, view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { pickingFiles } from "../attachments/pick-files.ts";
import { showPage } from "../inspector/navigation.ts";
import { currentTarget, deliveryBlock } from "./chat-timeline.ts";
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

/** Keep Stop reachable even when the composer is collapsed. */
export function Stop({ task }: { task: Task }) {
  const { controller, host } = view();
  if (composerMode(task) === "idle") return null;

  return (
    <Action
      id="composer-stop"
      label="Stop"
      quiet
      disabled={composerState(task).disabled}
      onPress={async () => {
        const current = currentTarget(task, true);
        if (!current) return;
        const stopping = stopTurn(controller, current);
        host.redraw();
        await stopping;
        host.redraw();
      }}
    />
  );
}

/** A missing checkout blocks sending. A running worker can still be stopped. */
function composerState(task: Task) {
  const { state, controller, local } = view();
  const session = controller.session.get("task", task.id);

  const { composerSending, composerStopping } = session;

  const chat = state.chat?.task === task.id ? state.chat : undefined;
  const missing = chat?.missing;

  const disabled =
    !chat || state.busy || !state.connected || Boolean(composerStopping);

  const reason = deliveryBlock(task);

  const blocked =
    pickingFiles(local) ||
    disabled ||
    composerSending ||
    missing ||
    Boolean(reason);

  let status;
  if (composerSending) status = "Sending…";
  if (composerStopping) status = "Stopping the current turn…";

  return { session, disabled, missing, blocked, status, reason };
}

/**
 * Enter sends, or steers while a turn runs. While the worker waits for input,
 * messages can only be queued.
 */
export function Composer({ task }: { task: Task }) {
  const { controller, local, state, host } = view();

  const { session, missing, blocked, status, reason } = composerState(task);
  const { composerDraft, composerError } = session;

  const mode = composerMode(task);
  const queueOnly = mode === "input" || task.pending_steers.length > 0;
  const hasMessage = hasText(composerDraft);

  const send = async (delivery: Delivery) => {
    const current = currentTarget(task);

    if (
      !current ||
      blocked ||
      composerState(current).blocked ||
      spentBudget(current)
    ) {
      return;
    }

    if (
      delivery === "steer" &&
      (current.pending_steers.length || current.pending_input)
    ) {
      return;
    }

    const sending = sendDraft(controller, current, delivery);

    host.redraw();
    await sending;
    host.redraw();
  };

  // A reply already sent makes the next message a follow-up.
  let submitLabel = "Send";

  if (queueOnly) {
    submitLabel = "Queue";
  } else if (mode === "busy" && task.reply?.turn !== task.turn) {
    submitLabel = "Steer";
  }

  const submit = () => send(queueOnly ? "queue" : "steer");

  const collapsed = isCollapsed(task);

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
        </Box>
        <QueueButton task={task} />
      </Box>
    );
  }

  const worker = providerName(task.provider, state.workers);

  const autoFocus = local.get<true>("preview:focus-composer");
  if (autoFocus) local.hold("preview:focus-composer", undefined);

  const field = `composer:${task.id}`;

  const input = (
    <Field
      id={field}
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
      redrawOn={hasText}
      onSubmit={submit}
    />
  );

  return (
    <Box flexDirection="column" gap="xs">
      {reason && <Help>{reason}</Help>}
      <Box alignItems="center" justifyContent="space-between" flexWrap="wrap">
        <Action
          id="run-settings"
          label={worker}
          quiet
          onPress={() => showPage("worker")}
        />
        <QueueButton task={task} />
      </Box>
      <DraftFiles scope="task" id={task.id} />
      {isTerminal() ? <Card appearance="filled">{input}</Card> : input}
      <Box columnGap="xs" alignItems="center">
        <AttachButton scope="task" id={task.id} field={field} />
        <Action
          id="commands"
          label="Commands"
          quiet
          onPress={() => showPage("commands")}
        />
        <Box flexGrow={1} flexShrink={1}>
          {status && <Help>{status}</Help>}
        </Box>

        {mode === "busy" && !queueOnly && (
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
