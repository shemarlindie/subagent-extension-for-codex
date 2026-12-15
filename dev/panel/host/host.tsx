import "./host.css";

import type {
  AppBridge,
  McpUiHostCapabilities,
  McpUiHostContext,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";

import type { Task } from "../../../src/core/shared/tasks/model.ts";
import type { UiStatePersistence } from "../../../src/panel/app/state/types.ts";
import { browserUiState } from "../../../src/panel/app/view-state.ts";
import {
  Icon,
  ICONS,
  type IconName,
} from "../../../src/panel/shared/components/icons/icons.tsx";
import { CLAUDE_CODE, DEFAULT_THEME, DEFAULT_WIDTH } from "../presets.ts";
import { PREVIEW_THREAD } from "../scenarios/fixtures.ts";
import {
  previewPlanUsageStates,
  type PreviewPlanUsageState,
} from "../scenarios/plan-usage.ts";
import { previewTool } from "../scenarios/tools.ts";
import { ClaudePreview } from "./claude-preview.tsx";
import { FixtureCheck } from "./fixture-check.tsx";
import {
  codexMeta,
  delayFixtureRead,
  filePickers,
  FIXTURE_SERVICE_TOOLS,
  fixtureCall,
  fixtureLaunchArgs,
  fixtureOptions,
  fixtureProjectEdit,
  fixtureServiceCall,
  hasProjectEdits,
  HOST_SETTINGS_KEY,
  normalizeCwd,
  parseStyles,
  settingsFrom,
  summarize,
  threadsOf,
  urlSettings,
  type LogEntry,
  type ProjectEdits,
  type Settings,
  type Thread,
} from "./host-helpers.ts";
import { HostToolbar } from "./host-toolbar.tsx";
import { ManagedPolicyField } from "./managed-policy-field.tsx";
import { connectPanel, inspectToolCall } from "./panel-bridge.ts";

type InspectorTab = "bridge-log" | "host-settings" | "icon-catalog";

type DevHostWindow = Window & {
  __SUBAGENT_PLATFORM_DEV_UI_STATE__?: UiStatePersistence;
  /** The Bridge log, newest first, for capture scripts to read. */
  __SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__?: LogEntry[];
};

const tabs: { id: InspectorTab; label: string }[] = [
  { id: "bridge-log", label: "Bridge log" },
  { id: "host-settings", label: "Host settings" },
  { id: "icon-catalog", label: "Icon catalog" },
];

const iconNames = Object.keys(ICONS) as IconName[];

const parentApproval =
  new URLSearchParams(location.search).get("parent") === "1";

const defaults: Settings = {
  source: "fixtures",
  launch: "thread",
  theme: DEFAULT_THEME,
  displayMode: "inline",
  width: DEFAULT_WIDTH,
  canSend: true,
  canShare: true,
  canDownload: true,
  canOpenFiles: true,
  showInspector: false,
  // The fixtures give most of their tasks to this thread.
  threadId: PREVIEW_THREAD,
  cwd: __DEV_HOST_CWD__,
  autoRegister: true,
  claudeUnavailable: false,
  claudeSignInEnding: false,
  managedPolicy: "",
  planUsage: "normal",
  successfulBudgetUpdates: false,
  slowAsyncReads: false,
  filePicker: "native",
  taskList: "standard",
  addedProjects: [],
  removedProjects: [],
  projectNames: {},
  styles: "",
};

function updateLink(changes: Record<string, string>, clearView = false) {
  const url = new URL(location.href);

  if (clearView) {
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith("dw_")) url.searchParams.delete(key);
    }
  }

  for (const [name, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }

  history.replaceState(history.state, "", url);
}

function loadSettings(): Settings {
  const linked = urlSettings(location.search);

  try {
    return {
      ...settingsFrom(defaults, localStorage.getItem(HOST_SETTINGS_KEY)),
      ...linked,
    };
  } catch {
    return { ...defaults, ...linked };
  }
}

function hostContext(settings: Settings): McpUiHostContext {
  const variables = parseStyles(settings.styles);

  return {
    theme: settings.theme,
    displayMode: settings.displayMode,
    availableDisplayModes: ["inline", "fullscreen"],
    platform: "desktop",
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(variables ? { styles: { variables } } : {}),
  } as McpUiHostContext;
}

const fixtureThreads = threadsOf(
  (
    previewTool("app_list_tasks", {
      conversation_id: null,
      archived: "include",
      read_completed: "all",
    }) as {
      tasks: Task[];
    }
  ).tasks,
);

// The only export, so Fast Refresh can swap it in place. main.tsx mounts it.
export function Host() {
  const [claude, setClaude] = useState(
    () => new URLSearchParams(location.search).get("surface") === CLAUDE_CODE,
  );

  const [settings, setSettings] = useState(loadSettings);

  const [task, setTask] = useState(() => {
    const params = new URLSearchParams(location.search);

    return claude ||
      (settings.source === "fixtures" && params.get("launch") === "task")
      ? (params.get("dw_task") ?? "")
      : "";
  });

  const inspectorTabs = claude
    ? tabs.filter((tab) => tab.id !== "icon-catalog")
    : tabs;

  const [viewState] = useState(() => browserUiState());

  const [activeInspectorTab, setActiveInspectorTab] =
    useState<InspectorTab>("bridge-log");

  const [session, setSession] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [height, setHeight] = useState(240);
  const bridge = useRef<AppBridge | undefined>(undefined);
  const [liveThreads, setLiveThreads] = useState<Thread[]>([]);

  // Read by the running session's tool calls, which a registration must not relaunch.
  const projectEdits = useRef<ProjectEdits>({
    addedProjects: settings.addedProjects,
    removedProjects: settings.removedProjects,
    projectNames: settings.projectNames,
  });

  const frame = useRef<HTMLIFrameElement>(null);

  const update = (patch: Partial<Settings>) =>
    setSettings((current) => ({ ...current, ...patch }));

  const applyEdits = (edits: ProjectEdits) => {
    projectEdits.current = edits;
    update(edits);
  };

  // Clearing projects changes what the panel was launched with, so relaunch.
  const resetProjects = () => {
    applyEdits({
      addedProjects: [],
      removedProjects: [],
      projectNames: {},
    });

    setSession((n) => n + 1);
  };

  // Arrow keys move and activate tabs; Home and End select the endpoints.
  const handleInspectorTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;

    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );

    const currentIndex = tabs.indexOf(event.target as HTMLButtonElement);
    if (currentIndex < 0) return;

    event.preventDefault();

    let nextIndex =
      (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) %
      tabs.length;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;

    const nextTab = inspectorTabs.at(nextIndex);

    if (!nextTab) return;

    setActiveInspectorTab(nextTab.id);
    tabs[nextIndex]?.focus();
  };

  // Clears the inspector and returns focus to the toggle that opened it.
  const closeInspector = () => {
    update({ showInspector: false });

    requestAnimationFrame(() =>
      document.getElementById("inspector-toggle")?.focus(),
    );
  };

  // Keep recording while closed so Bridge log can show the session history later.
  const record = (kind: string, detail?: unknown) =>
    setLog((entries) =>
      [
        {
          id: (entries[0]?.id ?? 0) + 1,
          time: new Date().toLocaleTimeString(),
          kind,
          detail,
        },
        ...entries,
      ].slice(0, 200),
    );

  useEffect(() => {
    try {
      localStorage.setItem(HOST_SETTINGS_KEY, JSON.stringify(settings));
    } catch {}

    document.documentElement.dataset.theme = settings.theme;
  }, [settings]);

  useEffect(() => {
    const hostWindow = window as DevHostWindow;
    hostWindow.__SUBAGENT_PLATFORM_DEV_UI_STATE__ = viewState;

    return () => {
      if (hostWindow.__SUBAGENT_PLATFORM_DEV_UI_STATE__ === viewState) {
        delete hostWindow.__SUBAGENT_PLATFORM_DEV_UI_STATE__;
      }
    };
  }, [viewState]);

  useEffect(() => {
    (window as DevHostWindow).__SUBAGENT_PLATFORM_DEV_BRIDGE_LOG__ = log;
  }, [log]);

  // Settings fixed at initialization; changing one starts a new panel session.
  const currentSettings: Settings = claude
    ? { ...settings, source: "fixtures" }
    : settings;

  const {
    source,
    launch,
    canSend,
    canShare,
    canDownload,
    canOpenFiles,
    threadId,
    cwd,
    autoRegister,
    claudeUnavailable,
    claudeSignInEnding,
    managedPolicy,
    planUsage,
    successfulBudgetUpdates,
    slowAsyncReads,
  } = currentSettings;

  const sessionKey = JSON.stringify([
    session,
    claude,
    task,
    settings.taskList,
    settings.filePicker,
    source,
    launch,
    canSend,
    canShare,
    canDownload,
    canOpenFiles,
    threadId,
    cwd,
    autoRegister,
    claudeUnavailable,
    claudeSignInEnding,
    managedPolicy,
    planUsage,
    successfulBudgetUpdates,
    slowAsyncReads,
  ]);

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    const current = { ...settings };

    const capabilities: McpUiHostCapabilities = {
      serverTools: {},
      openLinks: {},
      logging: {},
      ...(canSend ? { message: { text: {} } } : {}),
      ...(canShare ? { updateModelContext: { structuredContent: {} } } : {}),
      ...(canDownload ? { downloadFile: {} } : {}),
      ...(canOpenFiles ? { experimental: { "openai/files": {} } } : {}),
    };

    let client: Promise<Client> | undefined;

    const service = () =>
      (client ??= (async () => {
        const connection = new Client({
          name: "panel-dev-host",
          version: "0.0.0",
        });

        await connection.connect(
          new StreamableHTTPClientTransport(
            new URL("/service/mcp", location.origin),
          ),
        );

        return connection;
      })());

    // Offer the service's threads in the Thread picker. Read-only, and not
    // part of the panel's traffic, so it stays out of the bridge log.
    if (source === "live") {
      void service()
        .then((connection) =>
          connection.callTool({
            name: "app_list_tasks",
            arguments: {
              conversation_id: null,
              archived: "include",
              read_completed: "all",
            },
          }),
        )
        .then((result) =>
          setLiveThreads(
            threadsOf(
              (
                result.structuredContent as
                  { result?: { tasks: Task[] } } | undefined
              )?.result?.tasks ?? [],
            ),
          ),
        )
        .catch(() => setLiveThreads([]));
    }

    const call = async (name: string, args: Record<string, unknown> = {}) => {
      // Fixture service tools run the real service code on the Vite server.
      let served = "browser fixtures";
      if (source === "live") served = "service";
      else if (FIXTURE_SERVICE_TOOLS.includes(name)) served = "fixture service";

      let result;

      if (served === "service") {
        result = (await (
          await service()
        ).callTool({
          name,
          arguments: args,
          _meta: codexMeta(current),
        })) as CallToolResult;
      } else if (served === "fixture service") {
        result = await fixtureServiceCall(name, args);
      } else {
        result = fixtureCall(name, args, {
          parentApproval,
          ...fixtureOptions(current),
          ...projectEdits.current,
        });
      }

      if (source === "fixtures" && current.slowAsyncReads) {
        await delayFixtureRead(name);
      }

      if (source === "fixtures" && !result.isError) {
        const edits = fixtureProjectEdit(
          projectEdits.current,
          name,
          result.structuredContent?.result,
        );

        if (edits) applyEdits(edits);
      }

      record(
        result.isError ? "tool error" : "tool",
        inspectToolCall(name, served, args, result),
      );

      return result;
    };

    const next = connectPanel(iframe, "./panel.html", {
      name: "Panel dev host",
      capabilities,
      hostContext: hostContext(current),
      callTool: call,
      // Codex renders the panel as the result of its launch tool.
      launch: () =>
        call(
          !task && launch === "global"
            ? "app_open_subagent_extension_for_codex_global"
            : "open_subagent_extension_for_codex",
          source === "live" ? {} : fixtureLaunchArgs(current, task),
        ),
      record,
      onDisplayMode: (mode) => update({ displayMode: mode }),
      onHeight: setHeight,
    });

    bridge.current = next;

    return () => {
      bridge.current = undefined;
      void next.close();
      void client?.then((connection) => connection.close());
    };
    // sessionKey covers every setting fixed at initialization; the rest is
    // pushed as host context below, so other changes must not relaunch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  const { theme, displayMode, styles } = settings;

  useEffect(() => {
    bridge.current?.setHostContext(hostContext(settings));
    // Only these settings are part of the host context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, displayMode, styles]);

  const changeSurface = (next: boolean) => {
    const params = new URLSearchParams(location.search);
    const selected = source === "fixtures" ? (params.get("dw_task") ?? "") : "";

    updateLink(
      {
        surface: next ? CLAUDE_CODE : "",
        ...(selected && {
          data: "fixtures",
          launch: "task",
          display: "fullscreen",
        }),
      },
      !selected,
    );

    if (selected) update({ source: "fixtures", displayMode: "fullscreen" });
    setTask(selected);
    setClaude(next);
    setLog([]);

    if (activeInspectorTab === "icon-catalog") {
      setActiveInspectorTab("bridge-log");
    }
  };

  const changeTask = (id: string, scope = launch) => {
    updateLink(
      {
        dw_task: id,
        launch: id ? "task" : scope,
        ...(id && { display: "fullscreen", data: "fixtures" }),
      },
      true,
    );

    setTask(id);
    update({ launch: scope, ...(id && { displayMode: "fullscreen" }) });
  };

  const inline = !claude && displayMode === "inline";
  const knownThreads = source === "live" ? liveThreads : fixtureThreads;

  return (
    <div
      className={`host${settings.showInspector ? " inspector-open" : " inspector-closed"}`}
    >
      <HostToolbar
        claude={claude}
        onSurface={changeSurface}
        task={task}
        onTask={changeTask}
        knownThreads={knownThreads}
        settings={currentSettings}
        update={update}
        relaunch={() => setSession((n) => n + 1)}
      />
      <main className="stage">
        <div
          className={`frame ${inline ? "inline" : "fullscreen"}`}
          style={
            {
              "--frame-width":
                settings.width === "fill" ? "100%" : `${settings.width}px`,
              "--inline-frame-height": `${height}px`,
            } as CSSProperties
          }
        >
          {claude ? (
            <ClaudePreview
              key={sessionKey}
              settings={currentSettings}
              task={task}
              record={record}
              onEdits={applyEdits}
            />
          ) : (
            <iframe ref={frame} key={sessionKey} title="Delegated Work" />
          )}
        </div>
      </main>
      <aside
        id="inspector-pane"
        className="inspector"
        aria-label="Development inspector"
        hidden={!settings.showInspector}
      >
        <div className="inspector-header">
          <div
            className="inspector-tabs"
            role="tablist"
            aria-label="Inspector sections"
            onKeyDown={handleInspectorTabKeyDown}
          >
            {inspectorTabs.map(({ id, label }) => (
              <button
                key={id}
                id={`inspector-tab-${id}`}
                className="inspector-tab"
                type="button"
                role="tab"
                aria-selected={activeInspectorTab === id}
                aria-controls="inspector-panel"
                tabIndex={activeInspectorTab === id ? 0 : -1}
                onClick={() => setActiveInspectorTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className="inspector-close"
            type="button"
            aria-label="Close inspector"
            title="Close inspector"
            onClick={closeInspector}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
        <section
          id="inspector-panel"
          className="inspector-panel"
          role="tabpanel"
          aria-labelledby={`inspector-tab-${activeInspectorTab}`}
          tabIndex={0}
        >
          {settings.showInspector && activeInspectorTab === "bridge-log" && (
            <>
              <div className="inspector-section-header">
                <strong>Bridge log</strong>
                <button type="button" onClick={() => setLog([])}>
                  Clear
                </button>
              </div>
              <ol className="log-entries">
                {log.map((entry) => (
                  <li key={entry.id}>
                    <details>
                      <summary>
                        <time>{entry.time}</time> <b>{entry.kind}</b>{" "}
                        {summarize(entry)}
                      </summary>
                      <pre>{JSON.stringify(entry.detail, null, 2)}</pre>
                    </details>
                  </li>
                ))}
              </ol>
            </>
          )}
          {activeInspectorTab === "host-settings" && (
            <div className="host-settings">
              <label>
                Thread ID
                <input
                  key={`thread-${session}-${threadId}`}
                  defaultValue={threadId}
                  disabled={launch === "global" || Boolean(task)}
                  onBlur={(e) => update({ threadId: e.target.value.trim() })}
                />
              </label>
              {claude ? (
                <label>
                  File picker
                  <select
                    value={settings.filePicker}
                    onChange={(e) =>
                      update({
                        filePicker: e.target.value as Settings["filePicker"],
                      })
                    }
                  >
                    {Object.entries(filePickers).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label>
                    Sandbox cwd
                    <input
                      key={`cwd-${session}-${cwd}`}
                      defaultValue={cwd}
                      disabled={launch === "global" || Boolean(task)}
                      placeholder="file:///path/to/repository"
                      onBlur={(e) =>
                        update({ cwd: normalizeCwd(e.target.value) })
                      }
                    />
                  </label>
                  <FixtureCheck
                    checked={autoRegister}
                    live={source === "live"}
                    liveTitle="The live service uses your own setting."
                    onChange={(checked) => update({ autoRegister: checked })}
                  >
                    Automatically add chat projects
                  </FixtureCheck>
                </>
              )}
              <FixtureCheck
                checked={claudeUnavailable}
                live={source === "live"}
                liveTitle="The live service checks your installed Claude Code."
                onChange={(checked) => update({ claudeUnavailable: checked })}
              >
                Claude Code unavailable
              </FixtureCheck>
              <FixtureCheck
                checked={claudeSignInEnding}
                live={source === "live"}
                liveTitle="The live service reports your own sign-in."
                onChange={(checked) => update({ claudeSignInEnding: checked })}
              >
                Claude sign-in ending
              </FixtureCheck>
              <label
                title={
                  source === "live"
                    ? "The live service reads your account's usage."
                    : undefined
                }
              >
                Plan usage
                <select
                  value={planUsage}
                  disabled={source === "live"}
                  onChange={(e) =>
                    update({
                      planUsage: e.target.value as PreviewPlanUsageState,
                    })
                  }
                >
                  {Object.entries(previewPlanUsageStates).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <ManagedPolicyField
                value={managedPolicy}
                disabled={source === "live"}
                onChange={(value) => update({ managedPolicy: value })}
              />
              <div className="added-projects">
                <span>Added projects (fixtures)</span>
                {settings.addedProjects.length ? (
                  <ul>
                    {settings.addedProjects.map((repository) => (
                      <li key={repository}>{repository}</li>
                    ))}
                  </ul>
                ) : (
                  <small>None. Add project registers here until reset.</small>
                )}
                <button
                  type="button"
                  disabled={!hasProjectEdits(settings)}
                  onClick={resetProjects}
                >
                  Reset projects
                </button>
              </div>
              {!claude && (
                <label>
                  Host style variable overrides (JSON)
                  <textarea
                    rows={6}
                    value={styles}
                    placeholder='{"--color-background-primary": "#fff"}'
                    onChange={(e) => update({ styles: e.target.value })}
                  />
                  <small>
                    Leave blank to omit host style variables. Captured light and
                    dark maps are available as development references.
                  </small>
                </label>
              )}
            </div>
          )}
          {activeInspectorTab === "icon-catalog" && (
            <>
              <div className="inspector-section-header">
                <strong>Panel icons</strong>
                <span>{iconNames.length}</span>
              </div>
              <ul className="icon-catalog" aria-label="Panel icon catalog">
                {iconNames.map((name) => (
                  <li key={name} className="icon-catalog-item">
                    <Icon name={name} size={18} />
                    <code>{name}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </aside>
    </div>
  );
}
