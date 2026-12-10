import assert from "node:assert/strict";

import { test, vi } from "vitest";

import type { UiStatePersistence } from "./state/types.ts";
import {
  browserUiState,
  embeddedDevHostUiState,
  hostUiState,
} from "./view-state.ts";

function page(href: string) {
  let currentUrl = new URL(href);
  const values = new Map<string, string>();

  const storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  } as Storage;

  const win = {
    get location() {
      return { href: currentUrl.href };
    },
    history: {
      state: { keep: true },
      replaceState: (_state: unknown, _title: string, url: URL) => {
        currentUrl = new URL(url.href);
      },
    },
    localStorage: storage,
    sessionStorage: storage,
  } as unknown as Window;

  Object.defineProperty(win, "parent", {
    configurable: true,
    get: () => win,
  });

  return {
    win,
    storage,
    get href() {
      return currentUrl.href;
    },
  };
}

test("browser state keeps shareable choices in the URL without dropping unrelated state", () => {
  const browser = page(
    "https://example.test/panel?keep=1&dw_project=%2Frepo%2Fone&dw_task=task-1&dw_filter=active&dw_search=Migrate+me&dw_tab=details#activity",
  );

  const uiState = browserUiState(browser.win);

  assert.deepEqual(uiState.initial, {
    view: {
      repository: "/repo/one",
      selected: "task-1",
      filter: "active",
      search: "Migrate me",
      tab: "details",
    },
  });

  uiState.save({
    view: {
      repository: "/repo/two",
      browsing: true,
      filter: "failed",
      search: "",
    },
  });

  const url = new URL(browser.href);
  assert.equal(url.searchParams.get("keep"), "1");
  assert.equal(url.searchParams.get("dw_project"), "/repo/two");
  assert.equal(url.searchParams.get("dw_browse"), "1");
  assert.equal(url.searchParams.get("dw_filter"), "failed");
  assert.equal(url.searchParams.has("dw_task"), false);
  assert.equal(url.searchParams.get("dw_search"), "Migrate me");
  assert.equal(url.searchParams.has("dw_tab"), false);
  assert.equal(url.searchParams.has("dw_dlg_project"), false);
  assert.equal(url.hash, "#activity");

  uiState.flush?.();
  assert.equal(new URL(browser.href).searchParams.has("dw_search"), false);
});

test("dialog flags use one per unique dialog while drafts stay in local storage", () => {
  const browser = page("https://example.test/panel?keep=1");

  const dialogs = [
    {
      kind: "delegate" as const,
      repository: "/repo/one",
      revision: "main",
      draft: { description: "private task request" },
    },
    {
      kind: "file" as const,
      taskId: "task-1",
      path: "src/config.ts",
    },
  ];

  browserUiState(browser.win).save({ view: { selected: "task-1" }, dialogs });

  const url = new URL(browser.href);
  assert.equal(url.searchParams.get("dw_dlg_delegate"), "1");
  assert.equal(url.searchParams.get("dw_dlg_file"), "1");
  assert.equal(url.searchParams.has("dw_dlg_project"), false);
  assert.equal(browser.href.includes("private task request"), false);

  assert.deepEqual(browserUiState(browser.win).initial, {
    view: { selected: "task-1" },
    dialogs,
  });

  url.searchParams.delete("dw_dlg_file");
  browser.win.history.replaceState(browser.win.history.state, "", url);

  assert.deepEqual(browserUiState(browser.win).initial, {
    view: { selected: "task-1" },
    dialogs: [dialogs[0]],
  });

  browserUiState(browser.win).save({ view: { selected: "task-1" } });

  assert.equal(
    new URL(browser.href).searchParams.has("dw_dlg_delegate"),
    false,
  );

  assert.equal(new URL(browser.href).searchParams.has("dw_dlg_file"), false);

  assert.deepEqual(browserUiState(browser.win).initial, {
    view: { selected: "task-1" },
  });
});

test("debounces dialog draft writes, flushes pending drafts, and closes immediately", (t) => {
  vi.useFakeTimers();

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const browser = page("https://example.test/panel");
  const uiState = browserUiState(browser.win);

  const initial = {
    kind: "delegate" as const,
    repository: "/repo/one",
    revision: "main",
    draft: { description: "first" },
  };

  const updated = { ...initial, draft: { description: "updated" } };
  const storageKey = "subagent-extension-for-codex.dialog.v1";

  const stored = () =>
    JSON.parse(browser.storage.getItem(storageKey) ?? "null");

  uiState.save({ view: {}, dialogs: [initial] });
  uiState.save({ view: {}, dialogs: [updated] });

  assert.deepEqual(stored(), [initial]);
  assert.equal(new URL(browser.href).searchParams.get("dw_dlg_delegate"), "1");

  vi.advanceTimersByTime(249);
  assert.deepEqual(stored(), [initial]);

  vi.advanceTimersByTime(1);
  assert.deepEqual(stored(), [updated]);

  const flushed = { ...initial, draft: { description: "flush on leave" } };
  uiState.save({ view: {}, dialogs: [flushed] });
  uiState.flush?.();
  assert.deepEqual(stored(), [flushed]);

  uiState.save({ view: {}, dialogs: [] });
  assert.equal(browser.storage.getItem(storageKey), null);

  assert.equal(
    new URL(browser.href).searchParams.has("dw_dlg_delegate"),
    false,
  );
});

test("debounces search URL updates, resets while typing, and flushes on leave", (t) => {
  vi.useFakeTimers();

  t.onTestFinished(() => {
    vi.useRealTimers();
  });

  const browser = page("https://example.test/panel");
  const uiState = browserUiState(browser.win);

  uiState.save({ view: { search: "Mig", filter: "active" } });

  const params = new URL(browser.href).searchParams;
  assert.equal(params.get("dw_filter"), "active");
  assert.equal(params.has("dw_search"), false);

  vi.advanceTimersByTime(200);
  uiState.save({ view: { search: "Migrate", filter: "active" } });

  vi.advanceTimersByTime(249);
  assert.equal(new URL(browser.href).searchParams.has("dw_search"), false);

  vi.advanceTimersByTime(1);
  assert.equal(new URL(browser.href).searchParams.get("dw_search"), "Migrate");

  uiState.save({ view: { search: "Migrate config", filter: "active" } });
  uiState.flush?.();

  assert.equal(
    new URL(browser.href).searchParams.get("dw_search"),
    "Migrate config",
  );
});

test("action variants have distinct dialog flags", () => {
  const browser = page("https://example.test/panel");

  const dialogs = [
    { kind: "handoff" as const, taskId: "task-1" },
    { kind: "respond" as const, taskId: "task-1", requestId: "request-1" },
    { kind: "delete" as const, taskId: "task-3" },
    { kind: "worktree" as const, action: "remove" as const, taskId: "task-1" },
    {
      kind: "worktree" as const,
      action: "delete-branch" as const,
      taskId: "task-2",
    },
  ];

  browserUiState(browser.win).save({ view: {}, dialogs });

  const params = new URL(browser.href).searchParams;
  assert.equal(params.get("dw_dlg_handoff"), "1");
  assert.equal(params.get("dw_dlg_permission"), "1");
  assert.equal(params.get("dw_dlg_delete_task"), "1");
  assert.equal(params.get("dw_dlg_worktree_remove"), "1");
  assert.equal(params.get("dw_dlg_worktree_delete_branch"), "1");
  assert.equal(params.has("dw_dlg_control"), false);
  assert.deepEqual(browserUiState(browser.win).initial.dialogs, dialogs);
});

test("invalid URL choices are ignored and selected tasks suppress list mode", () => {
  const browser = page(
    "https://example.test/?dw_task=task-1&dw_browse=1&dw_filter=unknown&dw_tab=unknown",
  );

  assert.deepEqual(browserUiState(browser.win).initial, {
    view: { selected: "task-1" },
  });
});

test("a settings section link overrides the stored section once", () => {
  const browser = page(
    "https://example.test/?dw_page=settings&dw_section=about",
  );

  browser.storage.setItem(
    "subagent-extension-for-codex.settings-section.v1",
    "models",
  );

  const uiState = browserUiState(browser.win);
  assert.equal(uiState.initial.lastSettingsSection, "about");

  uiState.save({ view: { page: "settings" }, lastSettingsSection: "about" });
  assert.equal(new URL(browser.href).searchParams.has("dw_section"), false);

  assert.equal(
    browserUiState(browser.win).initial.lastSettingsSection,
    "about",
  );
});

test("an embedded dev panel shares its host's URL and local dialog storage", () => {
  const host = page("http://localhost:5317/?keep=host");

  const hostWindow = host.win as Window & {
    __SUBAGENT_PLATFORM_DEV_UI_STATE__?: UiStatePersistence;
  };

  hostWindow.__SUBAGENT_PLATFORM_DEV_UI_STATE__ = browserUiState(host.win);

  const frame = page("http://localhost:5317/panel.html");

  Object.defineProperty(frame.win, "parent", {
    configurable: true,
    get: () => host.win,
  });

  const embedded = embeddedDevHostUiState(frame.win);
  assert.ok(embedded);
  assert.deepEqual(embedded.initial, { view: {} });

  embedded.save({
    view: { selected: "task-2", tab: "activity" },
    dialogs: [{ kind: "project", repository: "/repo/two" }],
  });

  const url = new URL(host.href);
  assert.equal(url.searchParams.get("keep"), "host");
  assert.equal(url.searchParams.get("dw_task"), "task-2");
  assert.equal(url.searchParams.get("dw_tab"), "activity");
  assert.equal(url.searchParams.get("dw_dlg_project"), "1");
  assert.equal(embedded.initial.dialogs?.[0]?.kind, "project");
  assert.equal(embeddedDevHostUiState(host.win), undefined);
});

test("a real host keeps composer text, dialogs and the Settings section across a reload", () => {
  const frame = page("codex-sandbox://mcp-app.example/panel.html");
  const before = hostUiState(frame.win);

  const dialogs = [
    { kind: "delegate" as const, draft: { description: "Half-written task" } },
  ];

  before.save({
    view: { selected: "task-2" },
    dialogs,
    dialogChat: "chat-a",
    lastSettingsSection: "models",
  });

  before.composerDrafts?.write("task", "task-2", "Half-written reply");
  before.flush?.();

  const after = hostUiState(frame.win);

  // The host's opening data chooses the view.
  assert.deepEqual(after.initial, {
    view: {},
    dialogs,
    dialogChat: "chat-a",
    lastSettingsSection: "models",
  });

  assert.equal(
    after.composerDrafts?.read("task", "task-2"),
    "Half-written reply",
  );

  assert.equal(frame.href, "codex-sandbox://mcp-app.example/panel.html");
});

test("a panel clears only a dialog stack it saved or reopened", () => {
  const frame = page("codex-sandbox://mcp-app.example/panel.html");
  const dialogs = [{ kind: "settings" as const }];
  const owner = hostUiState(frame.win);
  owner.save({ view: {}, dialogs });

  // Another chat's panel, with no dialog open.
  hostUiState(frame.win).save({ view: {} });
  assert.deepEqual(hostUiState(frame.win).initial.dialogs, dialogs);

  owner.save({ view: {} });
  assert.equal(hostUiState(frame.win).initial.dialogs, undefined);
});

test("Projects page survives reload alongside the task view and Back clears its URL choice", () => {
  const browser = page(
    "https://example.test/panel?dw_page=projects&dw_task=one&dw_search=Review",
  );

  const state = browserUiState(browser.win);
  assert.equal(state.initial.view.page, "projects");
  assert.equal(state.initial.view.selected, "one");
  state.save({ view: { page: "tasks", selected: "one", search: "Review" } });
  state.flush?.();
  assert.equal(new URL(browser.href).searchParams.get("dw_page"), null);
  assert.equal(new URL(browser.href).searchParams.get("dw_task"), "one");
});
