import { Action } from "../../ui/action.tsx";
import { copyLabel, copyPress } from "../../ui/copied.ts";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { view } from "../../ui/view.ts";

/** Hand off exactly the reviewed text. Only the parent can acknowledge a read. */
export function ParentMessage({
  message,
}: {
  message: { value: string; save: (text: string) => void };
}) {
  const { controller, host, state, local } = view();
  const target = local.load("dialog:parent-session", host.sessionId);

  const deliver = (insert: boolean) => {
    const text = message.value;

    if (!hasText(text) || state.dialog !== controller.getSnapshot().dialog) {
      return;
    }

    return controller.submit(async () => {
      const session = await host.sessionId();
      const now = controller.getSnapshot();

      if (
        target.value !== session ||
        state.scopeVersion !== now.scopeVersion ||
        state.dialog !== now.dialog
      ) {
        throw Error("The conversation changed. Reopen this review.");
      }

      if (insert) await host.appendPrompt(text);
      else await host.submit(text);
      host.notify(insert ? "Added to your prompt" : "Sent to Claude Code");
    });
  };

  const disabled = state.busy || !hasText(message.value) || !target.value;

  return (
    <Box flexDirection="column" gap="sm">
      <Field
        id="handoff-message"
        placeholder="Message"
        rows={20}
        value={message.value}
        onInput={message.save}
        redrawOn={hasText}
      />
      {target.error && <Help>{target.error}</Help>}
      <Help>
        Insert adds to the end of your prompt. Send submits this message now.
      </Help>
      <FormFooter
        label="Send"
        disabled={disabled}
        dismissLabel="Close"
        onSubmit={() => deliver(false)}
      >
        <Action
          id="handoff-copy"
          label={copyLabel("handoff-copy", "Copy")}
          // Typing doesn't always redraw, so read the draft when pressed.
          onPress={(surface) =>
            copyPress("handoff-copy", message.value)(surface)
          }
        />
        <Action
          id="handoff-insert"
          label="Insert"
          disabled={disabled}
          onPress={() => deliver(true)}
        />
      </FormFooter>
    </Box>
  );
}
