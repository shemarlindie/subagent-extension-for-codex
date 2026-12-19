import type { PersistedDialog } from "../../../../../panel/app/state/types.ts";
import { view } from "../../ui/view.ts";

/** Read the latest draft even if typing did not redraw the form. */
export function dialogField<T>(
  kind: PersistedDialog["kind"],
  name: string,
  initial: T,
) {
  const { dialogs } = view().controller;

  return {
    get value() {
      const saved = dialogs.draft(kind)?.[name];

      return typeof saved === typeof initial ? (saved as T) : initial;
    },
    save: (value: T) => dialogs.saveField(kind, name, value),
  };
}
