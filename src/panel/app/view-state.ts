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

function pageStorage(win: Window): Storage | undefined {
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

function dialogStackIdentity(dialogs: PersistedDialog[]) {
  return JSON.stringify(dialogs.map(({ draft: _draft, ...dialog }) => dialog));
}

/** Keeps shareable view choices in the URL and private dialog drafts in local storage. */
export function browserUiState(win: Window = window): UiStatePersistence {
  const storage = pageStorage(win);
  const composerDrafts = browserComposerDrafts(storage);

  let persistedDialogs = readDialogs(storage);
  let persistedSettingsSection = settingsSection(
    readString(storage, SETTINGS_SECTION_STORAGE_KEY),
  );
  const searchSave = deferredSave();
  const dialogSave = deferredSave();
  let persistedSearch =
    new URL(win.location.href).searchParams.get(keys.search) ?? "";

  const saveSearch = (search: string) => {
    const url = new URL(win.location.href);
    if (search) url.searchParams.set(keys.search, search);
    else url.searchParams.delete(keys.search);
    persistedSearch = search;
    replaceUrl(win, url);
  };

  const saveDialogs = (dialogs: PersistedDialog[]) => {
    persistedDialogs = dialogs;

    writeString(
      storage,
      DIALOG_STORAGE_KEY,
      dialogs.length ? JSON.stringify(dialogs) : undefined,
    );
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

      const dialogs = readDialogs(storage).filter((dialog) =>
        openIds.has(persistedDialogId(dialog)),
      );

      const section =
        settingsSection(url.searchParams.get(keys.section)) ??
        persistedSettingsSection;

      return {
        view: read(url),
        ...(section ? { lastSettingsSection: section } : {}),
        ...(dialogs.length ? { dialogs } : {}),
      };
    },
    save: (state) => {
      const dialogs = state.dialogs ?? [];
      const search = state.view.search ?? "";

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

      // Filtering stays live; only the URL write waits for typing to pause.
      searchSave.schedule(
        search !== persistedSearch ? () => saveSearch(search) : undefined,
      );

      const url = write(
        new URL(win.location.href),
        state.view,
        dialogs,
        persistedSearch,
      );

      replaceUrl(win, url);

      if (
        dialogStackIdentity(dialogs) !== dialogStackIdentity(persistedDialogs)
      ) {
        dialogSave.schedule();
        saveDialogs(dialogs);
      } else {
        const changed =
          JSON.stringify(dialogs) !== JSON.stringify(persistedDialogs);

        dialogSave.schedule(changed ? () => saveDialogs(dialogs) : undefined);
      }
    },
    flush() {
      searchSave.flush();
      dialogSave.flush();
      composerDrafts.flush();
    },
  };
}

/**
 * Keeps only unsent composer text in a real host's frame storage. Codex keeps
 * that storage on disk per app origin, so a reload or restart keeps the text.
 */
export function hostUiState(win: Window = window): UiStatePersistence {
  const composerDrafts = browserComposerDrafts(pageStorage(win));

  return {
    composerDrafts,
    initial: { view: {} },
    save: () => undefined,
    flush: () => composerDrafts.flush(),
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
