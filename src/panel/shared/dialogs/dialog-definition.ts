import type { ReactNode } from "react";

import type {
  DialogState,
  SettingsPageDialog,
  Snapshot,
} from "../../app/state/types.ts";

export type ModalDialog = Exclude<DialogState, SettingsPageDialog>;
export type DialogKind = ModalDialog["kind"];

type DialogOf<K extends DialogKind> = Extract<DialogState, { kind: K }>;

/** What a dialog variant contributes to the shared `DialogHost` shell. */
export interface DialogDefinition<K extends DialogKind> {
  /** A form with its own changing DialogHeading supplies null. */
  title: (dialog: DialogOf<K>) => ReactNode;
  /** A line under the title that describes the dialog. */
  subtitle?: (dialog: DialogOf<K>, state: Snapshot) => string | undefined;
  render: (dialog: DialogOf<K>) => ReactNode;
  /** Controls beside the title, which stay mounted as the dialog's content changes. */
  headingActions?: (dialog: DialogOf<K>) => ReactNode;
  /** Stable opener to remember when a menu item launches the dialog. */
  trigger?: (dialog: DialogOf<K>) => HTMLElement | null;
  /** Replacement control when the original trigger was unmounted, such as a menu item. */
  restoreFocus?: () => HTMLElement | null;
  /** The element to focus on open; defaults to the first focusable one. */
  initialFocus?: (
    popup: HTMLElement | null,
    dialog: DialogOf<K>,
  ) => HTMLElement | null;
}

export function defineDialog<K extends DialogKind>(
  definition: DialogDefinition<K>,
): DialogDefinition<K> {
  return definition;
}

export function firstTextField(popup: HTMLElement | null) {
  return (
    popup?.querySelector<HTMLElement>(
      "textarea, input:not([type=hidden], [type=checkbox], [type=radio])",
    ) ?? null
  );
}
