// Pure helpers for the panel dev host (host.tsx), kept apart from the
// component so tests can import them without mounting the page.
import type { McpUiDisplayMode } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import type { ProviderPolicy } from "../../../src/core/shared/providers/types.ts";
import { SendRejectedError } from "../../../src/core/shared/tasks/conversation/send-errors.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { PANEL_THEMES, PANEL_WIDTHS } from "../presets.ts";
import { withLongList } from "../scenarios/long-list-scenarios.ts";
import type { PreviewPlanUsageState } from "../scenarios/plan-usage.ts";
import { previewTool, type PreviewOptions } from "../scenarios/tools.ts";
import { saveSettings } from "../scenarios/view-tools.ts";

export const filePickers = {
  native: "Native dialog",
  single: "One file",
  multiple: "Multiple files",
  partial: "One file and one missing",
  cancel: "Cancel",
};

export type Settings = {
  source: "fixtures" | "live";
  launch: "thread" | "global";
  theme: keyof typeof PANEL_THEMES;
  displayMode: McpUiDisplayMode;
  width: string;
  canSend: boolean;
  canShare: boolean;
  canDownload: boolean;
  /** Advertises `openai/files`. The host logs each open instead of showing it. */
  canOpenFiles: boolean;
  showInspector: boolean;
  threadId: string;
  cwd: string;
  /** Fixtures only; the live service uses the user's own setting. */
  autoRegister: boolean;
  /** Fixtures only; the live service checks the installed Claude Code. */
  claudeUnavailable: boolean;
  /** Fixtures only; the live service reports the user's own sign-in. */
  claudeSignInEnding: boolean;
  /** Fixtures only, as JSON; the live service asks each provider. */
  managedPolicy: string;
  /** Fixtures only; the live service reads the account's plan usage. */
  planUsage: PreviewPlanUsageState;
  /** Fixtures only; lets the preview simulate successful budget updates. */
  successfulBudgetUpdates: boolean;
  /** Fixtures only; delays content reads so loading placeholders can be inspected. */
  slowAsyncReads: boolean;
  filePicker: keyof typeof filePickers;
  /** Fixtures only; `long` adds 3,000 failed tasks in `/demo/history`. */
  taskList?: "standard" | "long";
  /** Projects registered in fixtures mode, kept until Reset. */
  addedProjects: string[];
  removedProjects?: string[];
  projectNames?: Record<string, string>;
  styles: string;
};

export type ProjectEdits = Pick<
  Settings,
  "addedProjects" | "removedProjects" | "projectNames"
>;

export function hasProjectEdits(settings: ProjectEdits) {
  return Boolean(
    settings.addedProjects.length ||
    settings.removedProjects?.length ||
    Object.keys(settings.projectNames ?? {}).length,
  );
}

/** Apply a successful registration change without relaunching the fixture panel. */
export function fixtureProjectEdit(
  edits: ProjectEdits,
  tool: string,
  result: unknown,
): ProjectEdits | undefined {
  const { addedProjects, removedProjects = [], projectNames = {} } = edits;

  if (tool === "app_register_project") {
    const { repository } = result as { repository: string };

    return {
      ...edits,
      addedProjects: [...new Set([...addedProjects, repository])],
      removedProjects: removedProjects.filter((path) => path !== repository),
    };
  }

  if (tool === "app_rename_project") {
    const { repository, name } = result as { repository: string; name: string };

    return { ...edits, projectNames: { ...projectNames, [repository]: name } };
  }

  if (tool !== "app_remove_project" && tool !== "app_remove_missing_projects") {
    return;
  }

  const paths =
    tool === "app_remove_project"
      ? [(result as { repository: string }).repository]
      : (result as { removed: string[] }).removed;

  const names = { ...projectNames };
  for (const path of paths) delete names[path];

  return {
    ...edits,
    removedProjects: [...new Set([...removedProjects, ...paths])],
    projectNames: names,
  };
}

/** Codex sends cwd as a file URI, so convert typed paths before storing them. */
export function normalizeCwd(value: string) {
  const cwd = value.trim();
  if (!cwd.startsWith("/")) return cwd;
  // The pathname setter also escapes "#" and "?", which encodeURI keeps.
  const url = new URL("file:///");
  url.pathname = cwd;

  return url.href;
}

// Each URL param names a toolbar choice and the values it accepts.
const URL_SETTINGS: Record<string, [keyof Settings, readonly string[]]> = {
  data: ["source", ["fixtures", "live"]],
  launch: ["launch", ["thread", "global"]],
  theme: ["theme", Object.keys(PANEL_THEMES)],
  display: ["displayMode", ["inline", "fullscreen"]],
  width: ["width", [...PANEL_WIDTHS, "fill"]],
  tasks: ["taskList", ["standard", "long"]],
};

/**
 * Toolbar choices a link sets, such as `?display=fullscreen&launch=global`.
 * They apply over the saved settings and are saved with them. Unknown values
 * are ignored.
 */
export function urlSettings(search: string): Partial<Settings> {
  const params = new URLSearchParams(search);

  return Object.fromEntries(
    Object.entries(URL_SETTINGS).flatMap(([param, [key, values]]) => {
      const value = params.get(param);

      return value && values.includes(value) ? [[key, value]] : [];
    }),
  );
}

/** The `localStorage` entry that holds the saved settings as JSON. */
export const HOST_SETTINGS_KEY = "panel-dev-host";

/** Saved settings over the defaults; unreadable storage falls back to them. */
export function settingsFrom(defaults: Settings, stored: string | null) {
  try {
    const parsed = JSON.parse(stored ?? "{}") as Record<string, unknown>;

    const saved = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => Object.hasOwn(defaults, key)),
    ) as Partial<Settings>;

    return { ...defaults, ...saved };
  } catch {
    return defaults;
  }
}

export function parseStyles(text: string): Record<string, string> | undefined {
  try {
    const value = JSON.parse(text);

    // Accept either the variables map or a whole hostContext.styles object.
    return value?.variables ?? value;
  } catch {
    return undefined;
  }
}

export function parseManagedPolicies(
  text: string,
): PreviewOptions["managedPolicy"] {
  try {
    const input: unknown = JSON.parse(text);

    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return undefined;
    }

    const result: Partial<Record<"claude" | "codex", ProviderPolicy>> = {};

    for (const [provider, value] of Object.entries(input)) {
      if (provider !== "claude" && provider !== "codex") return undefined;

      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
      }

      result[provider] = { managed: true, blocked: [], notes: [], ...value };
    }

    return result;
  } catch {
    return undefined;
  }
}

/** Request metadata Codex attaches to tool calls from a thread. */
export function codexMeta(
  settings: Pick<Settings, "launch" | "threadId" | "cwd">,
) {
  if (settings.launch === "global") return undefined;

  return {
    ...(settings.threadId ? { threadId: settings.threadId } : {}),
    ...(settings.cwd
      ? { "codex/sandbox-state-meta": { sandboxCwd: settings.cwd } }
      : {}),
  };
}

/**
 * Fixture stand-in for the service's withConversation: Codex launches with
 * empty arguments, and the service turns the thread metadata into these.
 */
export function fixtureLaunchArgs(
  settings: Pick<Settings, "launch" | "threadId" | "cwd">,
  task?: string,
) {
  if (task) return { task_id: task };
  const meta = codexMeta(settings);
  if (!meta) return {};

  return {
    ...(meta.threadId ? { conversation_id: meta.threadId } : {}),
    ...(meta["codex/sandbox-state-meta"]
      ? { host_directory: meta["codex/sandbox-state-meta"].sandboxCwd }
      : {}),
  };
}

/**
 * Fixture tools the Vite dev server answers with the real service code
 * (dev/panel/fixture-service/service.ts), for behavior the browser fixtures cannot fake.
 * The browser fixtures do not answer them. Changes are read from real Git
 * repositories built from dev/panel/scenarios/change-fixtures.ts.
 */
export const FIXTURE_SERVICE_TOOLS: string[] = [
  "app_get_change_counts",
  "app_get_change_list",
  "app_get_file_change",
  "get_changed_file",
  "app_remove_worktree",
  "app_delete_branch",
  "app_get_attachment",
  "app_get_attachment_path",
  "app_get_visual",
  "app_get_viewed_image",
  "app_stage_file",
  "app_get_task_file_path",
];

const FIXTURE_SERVICE_PATH = "/fixture-service/tools/";

/** Calls a fixture tool on the Vite dev server, shaped like fixtureCall's result. */
export async function fixtureServiceCall(
  name: string,
  args: Record<string, unknown>,
  request: typeof fetch = fetch,
): Promise<CallToolResult> {
  try {
    const response = await request(FIXTURE_SERVICE_PATH + name, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });

    const body = (await response.json()) as {
      result?: unknown;
      error?: string;
    };

    if (!response.ok) throw new Error(body.error ?? response.statusText);

    return {
      content: [{ type: "text", text: JSON.stringify(body.result) }],
      structuredContent: { result: body.result },
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: errorText(error),
        },
      ],
    };
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

// Keep mutations out of this list so the inspection toggle never delays writes.
const fixtureReadTools = new Set([
  "browse_files",
  "get_changed_file",
  "get_panel_context",
  "get_settings",
  "app_get_about",
  "app_get_attachment",
  "app_get_visual",
  "app_get_viewed_image",
  "app_get_original_response",
  "app_get_change_counts",
  "app_get_change_list",
  "app_get_file_change",
  "app_get_turn_activity",
  "app_list_commands",
  "list_projects",
  "app_list_tasks",
  "list_workers",
  "app_refresh_plan_usage",
  "app_wait_for_updates",
]);

export async function delayFixtureRead(name: string) {
  if (fixtureReadTools.has(name)) {
    await new Promise<void>((resolve) => setTimeout(resolve, 1200));
  }
}

/** Translate the host controls shared by browser and Claude Code fixtures. */
export function fixtureOptions(settings: Partial<Settings>) {
  return {
    autoRegisterChatProject: settings.autoRegister,
    claudeUnavailable: settings.claudeUnavailable,
    claudeSignInEnding: settings.claudeSignInEnding,
    managedPolicy: settings.managedPolicy
      ? parseManagedPolicies(settings.managedPolicy)
      : undefined,
    planUsage: settings.planUsage,
    successfulBudgetUpdates: settings.successfulBudgetUpdates,
    deferTaskList: settings.slowAsyncReads,
    longTaskList: settings.taskList === "long",
  };
}

type FixtureOptions = PreviewOptions & { longTaskList?: boolean };

/** Both hosts keep panel settings for the lifetime of the fixture session. */
export function fixtureResult(
  name: string,
  args: Record<string, unknown>,
  { longTaskList, ...options }: FixtureOptions,
) {
  return name === "app_update_settings"
    ? saveSettings(args.set)
    : previewTool(name, args, longTaskList ? withLongList(options) : options);
}

/**
 * A fixture result shaped like the service's MCP tool result. `longTaskList`
 * adds the long task list fixture.
 */
export function fixtureCall(
  name: string,
  args: Record<string, unknown>,
  options: FixtureOptions,
): CallToolResult {
  try {
    const result = fixtureResult(name, args, options);

    // The openers and settings tools return their payload unwrapped.
    const unwrapped =
      name.includes("open_subagent_platform") ||
      name.endsWith("_settings") ||
      name === "app_save_settings_file";

    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: (unwrapped ? result : { result }) as Record<
        string,
        unknown
      >,
    } satisfies CallToolResult;
  } catch (error) {
    return {
      isError: true,
      ...(error instanceof SendRejectedError
        ? { _meta: { send_rejected: true } }
        : {}),
      // Matches the service, which reports the message alone.
      content: [{ type: "text", text: errorText(error) }],
    } satisfies CallToolResult;
  }
}

export type Thread = { id: string; latest: string; tasks: number };

/** Conversations that have tasks, newest activity first. */
export function threadsOf(tasks: Task[]): Thread[] {
  const threads = new Map<string, Thread & { created: string }>();

  for (const task of tasks) {
    if (!task.conversation_id) continue;
    const thread = threads.get(task.conversation_id);

    if (!thread) {
      threads.set(task.conversation_id, {
        id: task.conversation_id,
        latest: task.title,
        created: task.created_at,
        tasks: 1,
      });
    } else {
      thread.tasks++;

      // The label names the thread's most recent task.
      if (task.created_at > thread.created) {
        Object.assign(thread, { latest: task.title, created: task.created_at });
      }
    }
  }

  return [...threads.values()]
    .sort((a, b) => b.created.localeCompare(a.created))
    .map(({ id, latest, tasks }) => ({ id, latest, tasks }));
}

/** Picker label; long IDs such as UUIDs are shortened. */
export function threadLabel({ id, latest, tasks }: Thread) {
  const name = id.length > 12 ? `${id.slice(0, 8)}…` : id || "(none)";

  return tasks
    ? `${name} · ${latest} (${tasks} ${tasks === 1 ? "task" : "tasks"})`
    : `${name} · no tasks`;
}

export type LogEntry = {
  id: number;
  time: string;
  kind: string;
  detail: unknown;
};

/** The Bridge log's one-line summary: a tool name or the entry's text. */
export function summarize(entry: LogEntry) {
  const detail = entry.detail as { name?: string } | string | undefined;

  return typeof detail === "string" ? detail : (detail?.name ?? "");
}
