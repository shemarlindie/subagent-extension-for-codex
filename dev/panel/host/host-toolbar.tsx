import type { McpUiDisplayMode } from "@modelcontextprotocol/ext-apps/app-bridge";

import { CLAUDE_CODE, PANEL_THEMES, PANEL_WIDTHS } from "../presets.ts";
import { previewTasks } from "../scenarios/fixtures.ts";
import { threadLabel, type Settings, type Thread } from "./host-helpers.ts";

const capabilities = [
  ["canSend", "Send messages"],
  ["canShare", "Update context"],
  ["canDownload", "File downloads"],
  ["canOpenFiles", "Open files"],
] as const;

type Props = {
  claude: boolean;
  onSurface: (claude: boolean) => void;
  task: string;
  onTask: (id: string, scope?: Settings["launch"]) => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  knownThreads: Thread[];
  relaunch: () => void;
};

export function HostToolbar({
  claude,
  onSurface,
  task,
  onTask,
  settings,
  update,
  knownThreads,
  relaunch,
}: Props) {
  const {
    source,
    launch,
    threadId,
    theme,
    displayMode,
    successfulBudgetUpdates,
  } = settings;

  // Keep a typed-in Thread ID selectable even when it has no tasks yet.
  const threadOptions = knownThreads.some((thread) => thread.id === threadId)
    ? knownThreads
    : [{ id: threadId, latest: "", tasks: 0 }, ...knownThreads];

  const changeSource = (value: string) => {
    if (task) onTask("");
    update({ source: value as Settings["source"] });
  };

  const changeLaunch = (value: string) => {
    if (value === "task") {
      onTask("preview-question");
    } else {
      onTask("", value as Settings["launch"]);
    }
  };

  return (
    <header className="toolbar">
      <label>
        Surface
        <select
          value={claude ? CLAUDE_CODE : "codex"}
          onChange={(e) => onSurface(e.target.value === CLAUDE_CODE)}
        >
          <option value="codex">Codex</option>
          <option value={CLAUDE_CODE}>Claude Code</option>
        </select>
      </label>
      {!claude && (
        <label>
          Data
          <select value={source} onChange={(e) => changeSource(e.target.value)}>
            <option value="fixtures">Fixtures</option>
            <option value="live">Live service</option>
          </select>
        </label>
      )}
      <label>
        Launch
        <select
          value={task ? "task" : launch}
          onChange={(e) => changeLaunch(e.target.value)}
        >
          <option value="thread">Thread</option>
          <option value="global">Global</option>
          {source === "fixtures" && <option value="task">Task</option>}
        </select>
      </label>
      {task ? (
        <label>
          Fixture
          <select
            className="thread"
            value={task}
            onChange={(e) => onTask(e.target.value)}
          >
            {previewTasks.map((t) => (
              <option value={t.id} key={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        launch === "thread" && (
          <label>
            Thread
            <select
              className="thread"
              value={threadId}
              onChange={(e) => update({ threadId: e.target.value })}
            >
              {threadOptions.map((thread) => (
                <option key={thread.id} value={thread.id} title={thread.id}>
                  {threadLabel(thread)}
                </option>
              ))}
            </select>
          </label>
        )
      )}
      <label>
        Theme
        <select
          value={theme}
          onChange={(e) =>
            update({ theme: e.target.value as Settings["theme"] })
          }
        >
          {Object.entries(PANEL_THEMES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!claude && (
        <label>
          Display
          <select
            value={displayMode}
            onChange={(e) =>
              update({ displayMode: e.target.value as McpUiDisplayMode })
            }
          >
            <option value="inline">Inline</option>
            <option value="fullscreen">Fullscreen</option>
          </select>
        </label>
      )}
      <label>
        Width
        <select
          value={settings.width}
          onChange={(e) => update({ width: e.target.value })}
        >
          {PANEL_WIDTHS.map((width) => (
            <option key={width} value={width}>
              {width}px
            </option>
          ))}
          <option value="fill">Fill</option>
        </select>
      </label>
      {!claude &&
        capabilities.map(([name, label]) => (
          <label className="check" key={name}>
            <input
              type="checkbox"
              checked={settings[name]}
              onChange={(e) => update({ [name]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      {source === "fixtures" && (
        <label
          className="check"
          title="Simulates successful limit updates in preview fixtures."
        >
          <input
            type="checkbox"
            checked={successfulBudgetUpdates}
            onChange={(e) =>
              update({ successfulBudgetUpdates: e.target.checked })
            }
          />
          Successful limit updates
        </label>
      )}
      {source === "fixtures" && (
        <label
          className="check"
          title="Delays fixture content reads by 1.2 seconds so loading placeholders can be inspected."
        >
          <input
            type="checkbox"
            checked={settings.slowAsyncReads}
            onChange={(e) => update({ slowAsyncReads: e.target.checked })}
          />
          Slow async reads
        </label>
      )}
      <button type="button" onClick={relaunch}>
        Relaunch
      </button>
      <button
        id="inspector-toggle"
        type="button"
        className={`inspector-toggle${settings.showInspector ? " active" : ""}`}
        aria-expanded={settings.showInspector}
        aria-controls="inspector-pane"
        onClick={() => update({ showInspector: !settings.showInspector })}
      >
        Inspector
      </button>
    </header>
  );
}
