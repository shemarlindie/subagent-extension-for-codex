import { IconAction } from "./action.tsx";
import { Box, Input } from "./elements.ts";
import { view } from "./view.ts";

type FieldProps = {
  id: string;
  placeholder?: string;
  /** The text as the panel holds it. */
  value: string;
  /** What Enter does, in a word or two. */
  submitLabel?: string;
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

/** What a field drew last, and the text the user has typed since. */
type Drawn = { frame: number; value: string; typed: string };

/** Long enough for one drawing to reach the surface before the next. */
const DRAW_DELAY_MS = 60;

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
  const { local, event, frame, controller, host } = view();
  const key = `field:${event.surface}:${id}`;
  const last = local.get<Drawn>(key);
  const added = last?.frame !== frame - 1;

  // The engine's own `autoFocus` works only as the pane takes the keyboard, and
  // focus set before this drawing shows is lost with the one it replaces.
  if (added && autoFocus) {
    setTimeout(() => void host.focus(id), DRAW_DELAY_MS);
  }

  let drawn = added ? { frame, value, typed: value } : { ...last, frame };

  if (value !== drawn.typed) {
    if (drawn.value === value) {
      // Only a different value replaces the typed text, so draw that first.
      drawn = { frame, value: drawn.typed, typed: drawn.typed };
      setTimeout(host.redraw, DRAW_DELAY_MS);
    } else {
      drawn = { frame, value, typed: value };
    }
  }

  local.hold(key, drawn);

  const typed = (text: string) => {
    const now = local.get(key, drawn);
    local.hold(key, { ...now, typed: text });
    onInput(text);
    // Desktop replaces even an unchanged input when the pane redraws.
    if (redrawOn && redrawOn(text) !== redrawOn(now.typed)) host.redraw();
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

/** A single-line query with a clear action next to the native field. */
export function SearchField(props: FieldProps) {
  const { host } = view();

  const clear = () => {
    props.onInput("");

    return host.focus(props.id);
  };

  return (
    <Box alignItems="center" columnGap="xs">
      <Field {...props} />
      {props.value && (
        <IconAction
          id={props.id + "-clear"}
          icon="close"
          label="Clear search"
          quiet
          onPress={clear}
        />
      )}
    </Box>
  );
}
