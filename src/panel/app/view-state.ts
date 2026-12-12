import { DEFAULT_PAGE, parsePage } from "./navigation/pages.ts";
import { browserComposerDrafts } from "./state/persistence/browser-composer-drafts.ts";
import {
  deferredSave,
  readString,
  writeString,
} from "./state/persistence/browser-storage.ts";
import {
  parsePersistedDialogs,
  persistedDialogId,
  persistedDialogIds,
  type PersistedDialogId,
} from "./state/persistence/dialog-persistence.ts";
import type {
  Filter,
  PersistedDialog,
  PersistedUiState,
  PersistedViewState,
  Tab,
  UiStatePersistence,
} from "./state/types.ts";

const keys = {
  page: "dw_page",
  project: "dw_project",
  task: "dw_task",
  browsing: "dw_browse",
  composing: "dw_compose",
  filter: "dw_filter",
  search: "dw_search",
  tab: "dw_tab",
  // Opens a settings section on load. The next save drops it from the URL.
  section: "dw_section",
} as const;

const DIALOG_STORAGE_KEY = "subagent-extension-for-codex.dialog.v1";

const DIALOG_CHAT_STORAGE_KEY = "subagent-extension-for-codex.dialog-chat.v1";

const SETTINGS_SECTION_STORAGE_KEY =
  "subagent-extension-for-codex.settings-section.v1";

const filters: Filter[] = [
  "all",
  "active",
  "attention",
  "completed",
  "failed",
  "unread",
];

const tabs: Tab[] = ["chat", "changes", "activity", "details"];

const dialogKey = (id: PersistedDialogId) => `dw_dlg_${id}`;

const settingsSection = (value: string | null | undefined) =>
  value && value.length <= 100 ? value : undefined;

type DevHostWindow = Window & {
  __SUBAGENT_PLATFORM_DEV_UI_STATE__?: UiStatePersistence;
};

function read(url: URL): PersistedViewState {
  const state: PersistedViewState = {};
  const params = url.searchParams;

  const page = parsePage(params.get(keys.page));
  if (page && page !== DEFAULT_PAGE) state.page = page;

  if (params.has(keys.project)) {
    const repository = params.get(keys.project);
    if (repository) state.repository = repository;
  }

  const task = params.get(keys.task);
  if (task) state.selected = task;

  const filter = params.get(keys.filter);

  if (filter && filters.includes(filter as Filter)) {
    state.filter = filter as Filter;
  }

  if (params.has(keys.search)) state.search = params.get(keys.search) ?? "";

  const tab = params.get(keys.tab);
  if (tab && tabs.includes(tab as Tab)) state.tab = tab as Tab;

  if (!state.selected && params.get(keys.composing) === "1") {
    state.composing = true;
    state.browsing = true;
  }

  if (!state.selected && params.get(keys.browsing) === "1") {
    state.browsing = true;
  }

  return state;
}

function write(
  url: URL,
  state: PersistedViewState,
  dialogs: PersistedDialog[],
  search = state.search,
) {
  const params = url.searchParams;
  Object.values(keys).forEach((key) => params.delete(key));
  persistedDialogIds.forEach((id) => params.delete(dialogKey(id)));

  if (state.page && state.page !== DEFAULT_PAGE) {
    params.set(keys.page, state.page);
  }

  if (state.repository) params.set(keys.project, state.repository);
  if (state.selected) params.set(keys.task, state.selected);
  else if (state.composing) params.set(keys.composing, "1");
  else if (state.browsing) params.set(keys.browsing, "1");
  if (state.filter) params.set(keys.filter, state.filter);
  if (search) params.set(keys.search, search);
  if (state.selected && state.tab) params.set(keys.tab, state.tab);

  dialogs.forEach((dialog) =>
    params.set(dialogKey(persistedDialogId(dialog)), "1"),
  );

  return url;
}

function replaceUrl(win: Window, url: URL) {
  if (url.href !== win.location.href) {
    win.history.replaceState(win.history.state, "", url);
  }
}

/** Where a page keeps its storage. The Claude Code mod supplies its own. */
type StorageWindow = Pick<Window, "localStorage" | "sessionStorage">;

function pageStorage(win: StorageWindow): Storage | undefined {
  try {
    return win.localStorage;
  } catch {
    try {
      return win.sessionStorage;
    } catch {
      return undefined;
    }
  }
}

function readDialogs(storage?: Storage): PersistedDialog[] {
  if (!storage) return [];

  try {
    const value = storage.getItem(DIALOG_STORAGE_KEY);

    return value ? parsePersistedDialogs(JSON.parse(value)) : [];
  } catch {
    return [];
  }
}

type SavedDialogStack = Pick<PersistedUiState, "dialogs" | "dialogChat">;

function readDialogStack(storage?: Storage): SavedDialogStack {
  const dialogs = readDialogs(storage);
  const chat = readString(storage, DIALOG_CHAT_STORAGE_KEY);

  return {
    ...(dialogs.length ? { dialogs } : {}),
    ...(dialogs.length && chat ? { dialogChat: chat } : {}),
  };
}

function dialogStackIdentity({ dialogs = [], dialogChat }: SavedDialogStack) {
  return JSON.stringify({
    dialogChat,
    dialogs: dialogs.map(({ draft: _draft, ...dialog }) => dialog),
  });
}

/**
 * Keeps the dialog stack with its drafts and chat digest, and the last Settings
 * section, in page storage. A new or closed dialog saves at once, and draft
 * edits wait for typing to pause. Panels can share the storage, so a panel
 * clears only a stack it saved or reopened.
 */
function storedDialogs(storage?: Storage) {
  let persisted = readDialogStack(storage);
  let persistedSettingsSection = settingsSection(
    readString(storage, SETTINGS_SECTION_STORAGE_KEY),
  );
  const dialogSave = deferredSave();
  let owned = false;

  const saveDialogs = (stack: SavedDialogStack) => {
    persisted = stack;
    const dialogs = stack.dialogs ?? [];

    writeString(
      storage,
      DIALOG_STORAGE_KEY,
      dialogs.length ? JSON.stringify(dialogs) : undefined,
    );

    writeString(
      storage,
      DIALOG_CHAT_STORAGE_KEY,
      dialogs.length ? stack.dialogChat : undefined,
    );
  };

  return {
    stack: () => persisted,
    settingsSection: () => persistedSettingsSection,
    save(state: PersistedUiState) {
      const stack: SavedDialogStack = {
        dialogs: state.dialogs ?? [],
        dialogChat: state.dialogChat,
      };

      if (
        state.lastSettingsSection &&
        state.lastSettingsSection !== persistedSettingsSection
      ) {
        persistedSettingsSection = state.lastSettingsSection;

        writeString(
          storage,
          SETTINGS_SECTION_STORAGE_KEY,
          persistedSettingsSection,
        );
      }

      if (stack.dialogs?.length) owned = true;
      else if (!owned) return;

      if (dialogStackIdentity(stack) !== dialogStackIdentity(persisted)) {
        dialogSave.schedule();
        saveDialogs(stack);
      } else {
        const changed =
          JSON.stringify(stack.dialogs) !==
          JSON.stringify(persisted.dialogs ?? []);

        dialogSave.schedule(changed ? () => saveDialogs(stack) : undefined);
      }
    },
    flush: dialogSave.flush,
  };
}

/** Keeps shareable view choices in the URL and private dialog drafts in local storage. */
export function browserUiState(win: Window = window): UiStatePersistence {
  const storage = pageStorage(win);
  const composerDrafts = browserComposerDrafts(storage);
  const dialogs = storedDialogs(storage);
  const searchSave = deferredSave();
  let persistedSearch =
    new URL(win.location.href).searchParams.get(keys.search) ?? "";

  const saveSearch = (search: string) => {
    const url = new URL(win.location.href);
    if (search) url.searchParams.set(keys.search, search);
    else url.searchParams.delete(keys.search);
    persistedSearch = search;
    replaceUrl(win, url);
  };

  return {
    composerDrafts,
    get initial() {
      const url = new URL(win.location.href);

      const openIds = new Set(
        persistedDialogIds.filter(
          (id) => url.searchParams.get(dialogKey(id)) === "1",
        ),
      );

      const openDialogs = readDialogs(storage).filter((dialog) =>
        openIds.has(persistedDialogId(dialog)),
      );

      const section =
        settingsSection(url.searchParams.get(keys.section)) ??
        dialogs.settingsSection();

      return {
        view: read(url),
        ...(section ? { lastSettingsSection: section } : {}),
        ...(openDialogs.length ? { dialogs: openDialogs } : {}),
      };
    },
    save: (state) => {
      const search = state.view.search ?? "";

      // Filtering stays live; only the URL write waits for typing to pause.
      searchSave.schedule(
        search !== persistedSearch ? () => saveSearch(search) : undefined,
      );

      const url = write(
        new URL(win.location.href),
        state.view,
        state.dialogs ?? [],
        persistedSearch,
      );

      replaceUrl(win, url);
      // Each tab's URL picks its own dialogs, so the stack needs no chat.
      dialogs.save({ ...state, dialogChat: undefined });
    },
    flush() {
      searchSave.flush();
      dialogs.flush();
      composerDrafts.flush();
    },
  };
}

/**
 * Keeps unsent composer text, open dialogs with their drafts and the last
 * Settings section in a real host's frame storage, which Codex keeps on disk.
 * Every panel in the host shares that storage, so view choices come from the
 * host's opening data instead.
 */
export function hostUiState(win: StorageWindow = window): UiStatePersistence {
  const storage = pageStorage(win);
  const composerDrafts = browserComposerDrafts(storage);
  const dialogs = storedDialogs(storage);
  const section = dialogs.settingsSection();

  return {
    composerDrafts,
    initial: {
      view: {},
      ...(section ? { lastSettingsSection: section } : {}),
      ...dialogs.stack(),
    },
    save: (state) => dialogs.save(state),
    flush() {
      dialogs.flush();
      composerDrafts.flush();
    },
  };
}

/** Uses the mock host's outer URL when the panel is running in its iframe. */
export function embeddedDevHostUiState(
  win: Window = window,
): UiStatePersistence | undefined {
  try {
    if (win.parent === win) return undefined;

    return (win.parent as DevHostWindow).__SUBAGENT_PLATFORM_DEV_UI_STATE__;
  } catch {
    // Real MCP hosts are commonly cross-origin and do not expose this bridge.
    return undefined;
  }
}
