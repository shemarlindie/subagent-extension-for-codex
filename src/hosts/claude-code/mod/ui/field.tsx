import { Input } from "./elements.ts";
import { view } from "./view.ts";

type FieldProps = {
  id: string;
  label?: string;
  placeholder?: string;
  /** The text as the panel holds it. */
  value: string;
  /** What Enter does, in a word or two. */
  submitLabel?: string;
  rows?: number;
  autoFocus?: true;
  onInput: (value: string) => void;
  /** Runs on Enter, after `onInput`. */
  onSubmit?: (value: string) => unknown;
};

/** What a field drew last, and the text the user has typed since. */
type Drawn = { frame: number; value: string; typed: string };

/** Long enough for one drawing to reach the surface before the next. */
const REPLACE_DELAY_MS = 60;

/**
 * A text field. Drawing typed text back drops characters typed meanwhile, so
 * the field keeps its own text and gets a value only when it appears or when
 * the panel changes the text, such as clearing it.
 */
export function Field({ id, value, onInput, onSubmit, ...props }: FieldProps) {
  const { local, event, frame, controller, host } = view();
  const key = `field:${event.surface}:${id}`;
  const last = local.get<Drawn | undefined>(key, undefined);
  const added = last?.frame !== frame - 1;
  let drawn = added ? { frame, value, typed: value } : { ...last, frame };

  if (value !== drawn.typed) {
    if (drawn.value === value) {
      // Only a different value replaces the typed text, so draw that first.
      drawn = { frame, value: drawn.typed, typed: drawn.typed };
      setTimeout(host.redraw, REPLACE_DELAY_MS);
    } else {
      drawn = { frame, value, typed: value };
    }
  }

  local.hold(key, drawn);

  const typed = (text: string) => {
    const now = local.get(key, drawn);
    local.hold(key, { ...now, typed: text });
    onInput(text);
    host.redraw();
  };

  return (
    <Input
      key={id}
      {...props}
      value={drawn.value}
      onInput={typed}
      onSubmit={(text) => {
        typed(text);
        if (onSubmit) controller.run(async () => void (await onSubmit(text)));
      }}
    />
  );
}
