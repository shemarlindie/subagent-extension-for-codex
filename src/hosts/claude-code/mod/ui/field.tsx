import { Action } from "./action.tsx";
import { Box, Input, Text } from "./elements.ts";
import { view } from "./view.ts";

type FieldProps = {
  id: string;
  placeholder?: string;
  /** The text as the panel holds it. */
  value: string;
  rows?: number;
  /** Takes the focus each time the field appears. */
  autoFocus?: true;
  onInput: (value: string) => void;
  /** For storage-only handlers, what the controls around this field depend on. */
  redrawOn?: (text: string) => boolean | string | undefined;
  /** Runs on Enter, after `onInput`. */
  onSubmit?: (value: string) => unknown;
};

/** Whether a draft enables its action. */
export const hasText = (text: string) => Boolean(text.trim());

/** Long enough for one drawing to reach the surface before the next. */
const DRAW_DELAY_MS = 60;

/** Focus the field once the host has replaced the previous drawing. */
export function focusField(id: string) {
  const { host } = view();
  setTimeout(() => void host.focus(id), DRAW_DELAY_MS);
}

/**
 * A text field. Drawing typed text back drops characters typed meanwhile, so
 * the field keeps its own text and gets a value only when it appears or when
 * the panel changes the text, such as clearing it.
 */
export function Field({
  id,
  value,
  autoFocus,
  onInput,
  redrawOn,
  onSubmit,
  ...props
}: FieldProps) {
  const { fields, previousFields, controller, host } = view();
  const last = previousFields?.get(id);

  // The engine's own `autoFocus` works only as the pane takes the keyboard, and
  // focus set before this drawing shows is lost with the one it replaces.
  if (!last && autoFocus) focusField(id);

  let drawn = last ?? { value, typed: value };

  if (value !== drawn.typed) {
    if (drawn.value === value) {
      // Only a different value replaces the typed text, so draw that first.
      drawn = { value: drawn.typed, typed: drawn.typed };
      setTimeout(host.redraw, DRAW_DELAY_MS);
    } else {
      drawn = { value, typed: value };
    }
  }

  fields.set(id, drawn);

  const typed = (text: string) => {
    const previous = drawn.typed;
    drawn.typed = text;
    onInput(text);
    // Desktop replaces even an unchanged input when the pane redraws.
    if (redrawOn && redrawOn(text) !== redrawOn(previous)) host.redraw();
  };

  return (
    <Input
      key={id}
      {...props}
      {...(autoFocus ? { autoFocus } : {})}
      value={drawn.value}
      onInput={typed}
      onSubmit={(text) => {
        typed(text);
        if (onSubmit) controller.run(async () => void (await onSubmit(text)));
      }}
    />
  );
}

type SearchFieldProps = Pick<
  FieldProps,
  "id" | "placeholder" | "autoFocus" | "value" | "onInput"
>;

/** Keep typing local. Only an explicit search changes the results. */
export function SearchField({
  onInput,
  value,
  id,
  ...props
}: SearchFieldProps) {
  const { local, state } = view();
  const key = `search:${id}`;
  const saved = local.get<{ draft: string; scope: number; value: string }>(key);

  const draft =
    saved?.scope === state.scopeVersion && saved.value === value
      ? saved.draft
      : value;

  const apply = (text: string) => {
    local.clear(key);
    onInput(text.trim());
  };

  return (
    <Box flexDirection="column" gap="xs">
      <Box alignItems="center" columnGap="xs">
        <Field
          {...props}
          id={id}
          value={draft}
          onInput={(text) =>
            local.hold(key, { draft: text, scope: state.scopeVersion, value })
          }
          onSubmit={apply}
        />
        <Action
          id={id + "-apply"}
          label="Search"
          onPress={() => apply(local.get(key, { draft }).draft)}
        />
        <Action
          id={id + "-clear"}
          label="Reset"
          quiet
          onPress={() => apply("")}
        />
      </Box>
      {value && (
        <Text
          size="footnote"
          dimColor
          wrap="truncate-end"
        >{`Results for “${value}”`}</Text>
      )}
    </Box>
  );
}
