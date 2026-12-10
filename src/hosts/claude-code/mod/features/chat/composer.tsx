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
import { Box, Button, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { clip } from "../../ui/text.ts";
import { updateSession, view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import { RunSettings } from "./run-settings.tsx";

/** How many matching commands show at once. */
const SHOWN_COMMANDS = 5;

const SUBMIT_LABELS: Record<ComposerMode, string> = {
  idle: "send",
  busy: "steer",
  input: "queue",
};

/** The worker's slash commands that match the one being typed. */
function Commands({ task }: { task: Task }) {
  const { controller, local, event } = view();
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
    <Box flexDirection="column">
      {matches
        .slice(0, SHOWN_COMMANDS)
        .map(({ name, argument_hint, description }) => (
          <Button
            key={`command-${name}`}
            label={`/${name}`}
            plain
            onPress={() =>
              updateSession("task", task.id, { composerDraft: `/${name} ` })
            }
          >
            <Text>
              {clip(
                [`/${name} ${argument_hint}`.trim(), description]
                  .filter(Boolean)
                  .join("  "),
                event.props.bodyColumns - 2,
              )}
            </Text>
          </Button>
        ))}
      {matches.length > SHOWN_COMMANDS && (
        <Text dimColor>{matches.length - SHOWN_COMMANDS} more</Text>
      )}
    </Box>
  );
}

/**
 * Sends the user's messages. Enter sends, or steers while a turn runs. While
 * the worker waits for input, messages can only be queued.
 */
export function Composer({ task }: { task: Task }) {
  const { controller, reader, state, host } = view();

  const {
    composerDraft,
    composerError,
    composerSending,
    composerStopping,
    files = [],
  } = controller.session.get("task", task.id);

  const mode = composerMode(task);
  const spent = spentBudget(task);
  const ready = state.chat?.task === task.id;
  const blocked = !ready || state.busy || Boolean(spent);
  const hasMessage = Boolean(composerDraft.trim());

  const send = async (delivery: Delivery) => {
    if (blocked || files.some(({ upload }) => !upload)) return;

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

  return (
    <Box flexDirection="column">
      <Commands task={task} />
      <DraftFiles scope="task" id={task.id} />
      <Field
        id={`composer:${task.id}`}
        placeholder={
          spent
            ? "Raise the limit to continue"
            : `Work with ${providerName(task.provider, state.workers)}`
        }
        value={composerDraft}
        rows={2}
        submitLabel={mode === "busy" && replied ? "send" : SUBMIT_LABELS[mode]}
        onInput={(value) =>
          updateSession("task", task.id, { composerDraft: value })
        }
        onSubmit={() => send(mode === "input" ? "queue" : "steer")}
      />
      <Box columnGap={2} flexWrap="wrap">
        <AttachButton scope="task" id={task.id} />
        {mode === "busy" && hasMessage && (
          <Action
            id="composer-queue"
            label="Queue"
            quiet
            disabled={blocked}
            onPress={() => send("queue")}
          />
        )}
        {mode !== "idle" && (
          <Action
            id="composer-stop"
            label="Stop"
            quiet
            disabled={!ready || state.busy}
            onPress={stop}
          />
        )}
        {status && <Text dimColor>{status}</Text>}
      </Box>
      {composerError && <Text color="error">{composerError}</Text>}
      <RunSettings task={task} />
    </Box>
  );
}
