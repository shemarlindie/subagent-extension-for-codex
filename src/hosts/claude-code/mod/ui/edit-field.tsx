import { errorMessage } from "../../../../panel/shared/utils/error-message.ts";
import { Action } from "./action.tsx";
import { Actions } from "./actions.tsx";
import { Box } from "./elements.ts";
import { Failure } from "./feedback.tsx";
import { Field } from "./field.tsx";
import { view } from "./view.ts";

export type EditDraft = { text: string; error?: string };

type EditFieldProps = {
  /** The local draft key. Clearing it leaves edit mode. */
  id: string;
  draft: EditDraft;
  original: string;
  placeholder?: string;
  rows?: number;
  /** Return a failure message or throw to keep the draft open. */
  onSave: (text: string) => Promise<string | void>;
};

/** Edit a title or message in place. Enter and Save use the latest draft. */
export function EditField({
  id,
  draft,
  original,
  placeholder,
  rows,
  onSave,
}: EditFieldProps) {
  const { local, controller, state } = view();
  const changed = (text: string) => text !== "" && text !== original;
  const cancel = () => local.set(id, undefined);

  const save = async () => {
    const value = local.get<EditDraft>(id);
    const text = value?.text.trim() ?? "";

    if (!value || !changed(text) || controller.getSnapshot().busy) return;

    const error = await onSave(text).catch(errorMessage);

    // A new edit or a different task can replace the draft during the save.
    if (local.get(id) === value) {
      local.set(id, error ? { text: value.text, error } : undefined);
    }
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Box flexDirection={rows ? "column" : "row"} flexWrap="wrap" gap="xs">
        <Field
          id={id}
          value={draft.text}
          rows={rows}
          placeholder={placeholder}
          autoFocus
          onInput={(text) => {
            if (draft.error) local.set(id, { text });
            else local.hold(id, { text });
          }}
          redrawOn={draft.error ? undefined : (text) => changed(text.trim())}
          onSubmit={save}
        />
        <Box flexGrow={1} justifyContent="flex-end">
          <Actions>
            <Action id={id + "-cancel"} label="Cancel" quiet onPress={cancel} />
            <Action
              id={id + "-save"}
              label="Save"
              primary
              disabled={state.busy || !changed(draft.text.trim())}
              onPress={save}
            />
          </Actions>
        </Box>
      </Box>
      {draft.error && <Failure>{draft.error}</Failure>}
    </Box>
  );
}
