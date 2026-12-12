import type { PersistedDialog } from "../../../../../panel/app/state/types.ts";
import { view } from "../../ui/view.ts";

/** One saved form field: its value, and how to change it. */
export function dialogField<T>(
  kind: PersistedDialog["kind"],
  name: string,
  initial: T,
): [T, (value: T) => void] {
  const { controller, host } = view();
  const saved = controller.dialogs.draft(kind)?.[name];

  return [
    typeof saved === typeof initial ? (saved as T) : initial,
    (value) => {
      controller.dialogs.saveField(kind, name, value);
      host.redraw();
    },
  ];
}
