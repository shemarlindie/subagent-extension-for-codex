import { Action } from "./action.tsx";
import { Box } from "./elements.ts";
import { Field } from "./field.tsx";
import { view } from "./view.ts";

type RenameFieldProps = {
  /** The local state key that holds the typed name. Clearing it closes the field. */
  id: string;
  placeholder: string;
  draft: string;
  onSave: (name: string) => unknown;
};

/** A field that renames something, in its name's place. */
export function RenameField({
  id,
  placeholder,
  draft,
  onSave,
}: RenameFieldProps) {
  const { local } = view();

  return (
    <Box columnGap="xs" alignItems="center" flexGrow={1}>
      <Field
        id={id}
        placeholder={placeholder}
        value={draft}
        autoFocus
        onInput={(value) => local.hold(id, value)}
        onSubmit={onSave}
      />
      <Action
        id={`${id}-save`}
        label="Rename"
        primary
        onPress={() => onSave(local.get(id, draft))}
      />
      <Action
        id={`${id}-cancel`}
        label="Cancel"
        quiet
        onPress={() => local.set(id, undefined)}
      />
    </Box>
  );
}
