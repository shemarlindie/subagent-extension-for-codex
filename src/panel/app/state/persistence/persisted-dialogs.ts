import type {
  DialogState,
  PersistedDialog,
  PersistedDialogDraft,
  PersistedUiState,
  Snapshot,
  Task,
} from "../types.ts";
import { persistDialog, sameDialogReference } from "./dialog-persistence.ts";
import { restoreDialog } from "./dialog-restoration.ts";

interface PersistedDialogsContext {
  snapshot(): Snapshot;
  closed(): boolean;
  /** Saves the view state once the first refresh has restored it. */
  changed(): void;
  /** Saves the view state now. */
  save(): void;
  show(dialog: DialogState): void;
  openSettings(): void;
  openDelegate(repository?: string, revision?: string): void;
}

/** What forms may change: drafts, not the dialog stack the controller owns. */
export type DialogDrafts = Pick<
  PersistedDialogs,
  | "draft"
  | "saveDraft"
  | "saveField"
  | "lastSettingsSection"
  | "saveSettingsSection"
>;

type SavedDialogs = Pick<
  PersistedUiState,
  "dialogs" | "dialogChat" | "lastSettingsSection"
>;

/**
 * Identifies a chat, or `-` for all chats, in saved state without saving its
 * ID. A collision would only reopen a dialog in another chat.
 */
export function chatDigest(conversation?: string) {
  if (!conversation) return "-";
  // 32-bit FNV-1a
  let hash = 0x811c9dc5;

  for (const char of conversation) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

/**
 * The dialogs the panel reopens after a reload, oldest first, with their
 * unsent drafts. The last one is the open dialog. Restoring one reads fresh
 * server data, and a dialog whose subject is gone is dropped for the one below.
 * Where panels for several chats share the saved stack, its adapter records
 * the chat, and a panel ignores a stack opened in another chat.
 */
export class PersistedDialogs {
  private dialogs: PersistedDialog[];
  /** The chat the reloaded stack came from, until the panel checks it. */
  private savedChat?: string;
  private settingsSection?: string;

  constructor(
    private context: PersistedDialogsContext,
    saved: SavedDialogs = {},
  ) {
    this.dialogs = saved.dialogs ?? [];
    if (this.dialogs.length) this.savedChat = saved.dialogChat;

    this.settingsSection = saved.lastSettingsSection;
  }

  latest() {
    return this.dialogs.at(-1);
  }

  /** The latest saved dialog, once the panel knows it belongs to this chat. */
  reopenable() {
    return this.checkSavedChat() ? this.latest() : undefined;
  }

  /**
   * Ignores a reloaded stack that another chat's panel saved, which stays
   * saved for that panel. Returns false until the panel knows its chat.
   */
  private checkSavedChat() {
    if (this.savedChat === undefined) return true;
    const { conversation, scopeKnown } = this.context.snapshot();
    if (!scopeKnown) return false;

    if (this.savedChat !== chatDigest(conversation)) this.dialogs = [];
    this.savedChat = undefined;

    return true;
  }

  /** What the view state saves for dialogs. */
  saved(): SavedDialogs {
    const { conversation } = this.context.snapshot();

    return {
      ...(this.settingsSection
        ? { lastSettingsSection: this.settingsSection }
        : {}),
      ...(this.dialogs.length
        ? { dialogs: [...this.dialogs], dialogChat: chatDigest(conversation) }
        : {}),
    };
  }

  /**
   * Records a newly shown dialog. The same dialog, or a loading dialog
   * finishing, replaces the latest entry and keeps its draft; any other
   * starts a new stack.
   */
  shown(previous: DialogState | undefined, dialog: DialogState) {
    if (dialog.kind === "attachment" || dialog.kind === "draft-attachment") {
      this.dialogs = [];

      return;
    }

    const descriptor = persistDialog(dialog);
    const latest = this.latest();

    // The same opening may learn its repository after the draft was seeded.
    const sameDelegate =
      previous?.kind === "delegate" &&
      dialog.kind === "delegate" &&
      previous.request === dialog.request;

    if (sameDialogReference(latest, descriptor) || sameDelegate) {
      this.dialogs[this.dialogs.length - 1] = {
        ...descriptor,
        ...(latest?.draft ? { draft: latest.draft } : {}),
      };
    } else {
      this.dialogs = [descriptor];
    }
  }

  /** Opens `dialog` with a seeded draft, above the open dialog when `stack` is set. */
  seed(dialog: DialogState, draft: PersistedDialogDraft, stack: boolean) {
    if (dialog.kind === "attachment" || dialog.kind === "draft-attachment") {
      return;
    }

    this.dialogs = [
      ...(stack ? this.dialogs : []),
      { ...persistDialog(dialog), draft },
    ];
  }

  /** Forgets the open dialog. */
  pop() {
    this.dialogs.pop();
  }

  clear() {
    this.dialogs = [];
  }

  draft(kind: PersistedDialog["kind"]) {
    const dialog = this.latest();

    return dialog?.kind === kind ? dialog.draft : undefined;
  }

  lastSettingsSection() {
    return this.settingsSection ?? "task";
  }

  saveSettingsSection(section: string) {
    this.settingsSection = section;
    this.context.changed();
  }

  saveDraft(kind: PersistedDialog["kind"], draft: PersistedDialogDraft) {
    const activeDialog = this.context.snapshot().dialog;
    if (activeDialog?.kind !== kind || this.context.closed()) return;
    const descriptor = this.latest() ?? persistDialog(activeDialog);
    if (descriptor.kind !== kind) return;
    if (!this.dialogs.length) this.dialogs.push(descriptor);

    this.dialogs[this.dialogs.length - 1] = {
      ...descriptor,
      draft: { ...descriptor.draft, ...draft },
    };

    this.context.changed();
  }

  saveField(kind: PersistedDialog["kind"], name: string, value: unknown) {
    this.saveDraft(kind, { [name]: value });
  }

  /** Reopens the latest saved dialog when none is open. */
  restore(tasks: Task[], scope: number) {
    if (!this.checkSavedChat()) return;
    let saved = this.latest();

    while (
      saved &&
      !this.context.closed() &&
      scope === this.context.snapshot().scopeVersion &&
      !this.context.snapshot().dialog
    ) {
      if (saved.kind === "settings") {
        this.context.openSettings();

        return;
      }

      if (saved.kind === "delegate") {
        this.context.openDelegate(saved.repository, saved.revision);

        return;
      }

      const dialog = restoreDialog(
        saved,
        tasks,
        scope,
        this.context.snapshot(),
      );

      if (dialog) {
        this.context.show(dialog);

        return;
      }

      this.dialogs.pop();
      this.context.save();
      saved = this.latest();
    }
  }
}
